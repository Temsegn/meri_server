import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import type { StepInput } from '../dto/courses.dto'
import { fileFields } from './course-file.repository'

const summaryFields = { id: true, title: true, summary: true, category: true, published: true, createdAt: true, updatedAt: true } as const
const stepFields = { id: true, title: true, body: true } as const

export type CourseFields = { title: string; summary: string; category: string; published: boolean }

/** The only code that touches the Course and CourseStep tables: a course and its steps change together. */
@Injectable()
export class CourseRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(where: { published?: true } = {}) {
    return this.prisma.course.findMany({ where, orderBy: { createdAt: 'desc' }, select: { ...summaryFields, _count: { select: { steps: true } } } })
  }

  find(id: string, where: { published?: true } = {}) {
    return this.prisma.course.findFirst({ where: { id, ...where }, select: { ...summaryFields, steps: { orderBy: { position: 'asc' }, select: stepFields }, files: { where: { ready: true }, orderBy: { createdAt: 'asc' }, select: fileFields } } })
  }

  /** The course's step ids and whether it is published, or null when there is no such course. */
  async outline(db: Db, id: string) {
    const course = await db.course.findUnique({ where: { id }, select: { title: true, published: true, steps: { select: { id: true } } } })
    return course && { title: course.title, published: course.published, stepIds: new Set(course.steps.map((s) => s.id)) }
  }

  /** Whether this step belongs to a published course. */
  async publishedStep(courseId: string, stepId: string) {
    return Boolean(await this.prisma.courseStep.findFirst({ where: { id: stepId, courseId, course: { published: true } }, select: { id: true } }))
  }

  async create(db: Db, course: CourseFields, steps: StepInput[]) {
    const { id } = await db.course.create({
      data: { ...course, steps: { create: steps.map(({ title, body }, position) => ({ title, body, position })) } },
      select: { id: true },
    })
    return id
  }

  /** Steps not in `steps` go, with everyone's progress on them; listed ones keep their ids and take their new place. */
  async replace(db: Db, id: string, course: CourseFields, steps: StepInput[]) {
    const kept = steps.flatMap((s) => (s.id ? [s.id] : []))
    await db.courseStep.deleteMany({ where: { courseId: id, id: { notIn: kept } } })
    for (const [position, { id: stepId, title, body }] of steps.entries()) {
      if (stepId) await db.courseStep.update({ where: { id: stepId }, data: { title, body, position } })
      else await db.courseStep.create({ data: { courseId: id, title, body, position } })
    }
    await db.course.update({ where: { id }, data: course })
  }

  /** Returns whether it existed. Steps and progress go with it. */
  async delete(db: Db, id: string) {
    const { count } = await db.course.deleteMany({ where: { id } })
    return count === 1
  }
}
