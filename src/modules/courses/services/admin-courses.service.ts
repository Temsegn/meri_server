import { Injectable } from '@nestjs/common'
import type { AccessUser } from '../../../core/access/access'
import { AuditService } from '../../../core/audit/audit.service'
import { PrismaService } from '../../../core/database/prisma.service'
import { CoursesErrors } from '../constants/courses.errors'
import type { SaveCourseDto } from '../dto/courses.dto'
import { CourseRepository } from '../repositories/course.repository'
import { CourseFilesService } from './course-files.service'

/** Super admins writing courses. Every change is audited. */
@Injectable()
export class AdminCoursesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly courses: CourseRepository,
    private readonly files: CourseFilesService,
    private readonly audit: AuditService,
  ) {}

  async list() {
    const courses = await this.courses.list()
    return { items: courses.map(({ _count, ...course }) => ({ ...course, steps: _count.steps })) }
  }

  async view(id: string) {
    const course = await this.courses.find(id)
    if (!course) throw CoursesErrors.notFound()
    return course
  }

  async create(admin: AccessUser, { steps, ...course }: SaveCourseDto) {
    const id = await this.prisma.$transaction(async (tx) => {
      const created = await this.courses.create(tx, course, steps)
      await this.audit.record({ actorId: admin.userId, action: 'courses.create', targetId: created, detail: { title: course.title, published: course.published } }, tx)
      return created
    })
    return this.view(id)
  }

  async update(admin: AccessUser, id: string, { steps, ...course }: SaveCourseDto) {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.courses.outline(tx, id)
      if (!before) throw CoursesErrors.notFound()
      if (steps.some((step) => step.id && !before.stepIds.has(step.id))) throw CoursesErrors.unknownStep()
      await this.courses.replace(tx, id, course, steps)
      await this.audit.record({ actorId: admin.userId, action: 'courses.update', targetId: id, detail: { title: course.title, published: course.published, wasPublished: before.published } }, tx)
    })
    return this.view(id)
  }

  async delete(admin: AccessUser, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const course = await this.courses.outline(tx, id)
      await this.files.removeAll(tx, id)
      if (!course || !(await this.courses.delete(tx, id))) throw CoursesErrors.notFound()
      await this.audit.record({ actorId: admin.userId, action: 'courses.delete', targetId: id, detail: { title: course.title } }, tx)
    })
  }
}
