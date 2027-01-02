import { Injectable, type OnModuleInit } from '@nestjs/common'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { ObjectStorage } from '../../../core/storage/object-storage.service'
import { type CourseFileJob, DELETE_COURSE_FILE_JOB, EXPIRE_COURSE_UPLOAD_JOB } from '../constants/courses.constants'
import { CourseFileRepository } from '../repositories/course-file.repository'

/** Keeps storage in step with the courses: removed files' bytes go, and uploads never finished expire. */
@Injectable()
export class CourseFileJobs implements OnModuleInit {
  constructor(
    private readonly jobs: JobQueue,
    private readonly storage: ObjectStorage,
    private readonly files: CourseFileRepository,
  ) {}

  onModuleInit() {
    this.jobs.handle<CourseFileJob>(DELETE_COURSE_FILE_JOB, ({ key }) => this.storage.delete(key), { maxAttempts: 12 })
    this.jobs.handle<CourseFileJob>(EXPIRE_COURSE_UPLOAD_JOB, (job) => this.expire(job), { maxAttempts: 12 })
  }

  private async expire({ id, key }: CourseFileJob) {
    if (await this.files.deleteUnfinished(id)) await this.storage.delete(key)
  }
}
