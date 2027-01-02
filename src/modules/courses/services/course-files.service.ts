import { Injectable } from '@nestjs/common'
import type { AccessUser } from '../../../core/access/access'
import { AuditService } from '../../../core/audit/audit.service'
import type { Db } from '../../../core/database/db'
import { lock } from '../../../core/database/locks'
import { PrismaService } from '../../../core/database/prisma.service'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { ObjectStorage } from '../../../core/storage/object-storage.service'
import { COURSE_LIMITS, courseFileKey, type CourseFileJob, DELETE_COURSE_FILE_JOB, EXPIRE_COURSE_UPLOAD_JOB } from '../constants/courses.constants'
import { CoursesErrors } from '../constants/courses.errors'
import type { AddCourseFileDto } from '../dto/courses.dto'
import { CourseFileRepository } from '../repositories/course-file.repository'
import { CourseRepository } from '../repositories/course.repository'

/** Files that come with a course. The admin's browser uploads straight to storage with a short-lived link; the file counts once its size is checked there. */
@Injectable()
export class CourseFilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly courses: CourseRepository,
    private readonly files: CourseFileRepository,
    private readonly storage: ObjectStorage,
    private readonly jobs: JobQueue,
    private readonly audit: AuditService,
  ) {}

  /** The file's row and a link to PUT its bytes to. */
  add(admin: AccessUser, courseId: string, data: AddCourseFileDto) {
    return this.prisma.$transaction(async (tx) => {
      await lock(tx, `course-files:${courseId}`)
      const course = await this.courses.find(courseId)
      if (!course) throw CoursesErrors.notFound()
      if ((await this.files.count(tx, courseId)) >= COURSE_LIMITS.files) throw CoursesErrors.tooManyFiles()
      const file = await this.files.create(tx, courseId, data)
      const key = courseFileKey(courseId, file.id)
      const upload = this.storage.uploadLink(key, data.type)
      const job: CourseFileJob = { id: file.id, key }
      await this.jobs.add(EXPIRE_COURSE_UPLOAD_JOB, job, { tx, runAt: new Date(Date.now() + COURSE_LIMITS.uploadHours * 3_600_000) })
      await this.audit.record({ actorId: admin.userId, action: 'courses.add-file', targetId: courseId, detail: { title: course.title, file: data.name } }, tx)
      return { ...file, upload }
    })
  }

  /** After the upload: it counts only when storage holds exactly the size announced. */
  async confirm(courseId: string, id: string) {
    const file = await this.files.find(courseId, id)
    if (!file) throw CoursesErrors.fileNotFound()
    if ((await this.storage.size(courseFileKey(courseId, id))) !== file.size) throw CoursesErrors.uploadIncomplete()
    await this.files.markReady(id)
    return file
  }

  async remove(admin: AccessUser, courseId: string, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const [course, file] = await Promise.all([this.courses.find(courseId), this.files.find(courseId, id)])
      if (!course || !file || !(await this.files.delete(tx, courseId, id))) throw CoursesErrors.fileNotFound()
      await this.deleteBytes(tx, courseId, [id])
      await this.audit.record({ actorId: admin.userId, action: 'courses.remove-file', targetId: courseId, detail: { title: course.title, file: file.name } }, tx)
    })
  }

  /** Before a course goes: its files' bytes go too. */
  async removeAll(tx: Db, courseId: string) {
    await this.deleteBytes(tx, courseId, await this.files.ids(tx, courseId))
  }

  /** For app users: a link to download a published course's file. */
  async downloadLink(courseId: string, id: string) {
    const file = await this.files.find(courseId, id, { ready: true, course: { published: true } })
    if (!file) throw CoursesErrors.fileNotFound()
    return this.storage.downloadLink(courseFileKey(courseId, id), file.name)
  }

  private async deleteBytes(tx: Db, courseId: string, ids: string[]) {
    if (ids.length) await this.jobs.addMany(DELETE_COURSE_FILE_JOB, ids.map((id): CourseFileJob => ({ id, key: courseFileKey(courseId, id) })), { tx })
  }
}
