import { Injectable } from '@nestjs/common'
import { CoursesErrors } from '../constants/courses.errors'
import { CourseProgressRepository } from '../repositories/course-progress.repository'
import { CourseRepository } from '../repositories/course.repository'

const published = { published: true } as const

/** Published courses as app users see them, with their own progress. */
@Injectable()
export class CoursesService {
  constructor(
    private readonly courses: CourseRepository,
    private readonly progress: CourseProgressRepository,
  ) {}

  async list(userId: string) {
    const [courses, done] = await Promise.all([this.courses.list(published), this.progress.doneSteps(userId)])
    const doneIn = (courseId: string) => done.filter((step) => step.courseId === courseId).length
    return { items: courses.map(({ id, title, summary, category, _count }) => ({ id, title, summary, category, steps: _count.steps, done: doneIn(id) })) }
  }

  async view(userId: string, id: string) {
    const course = await this.courses.find(id, published)
    if (!course) throw CoursesErrors.notFound()
    const done = new Set((await this.progress.doneSteps(userId, id)).map((step) => step.stepId))
    return { id, title: course.title, summary: course.summary, category: course.category, files: course.files, steps: course.steps.map((step) => ({ ...step, done: done.has(step.id) })) }
  }

  async markDone(userId: string, courseId: string, stepId: string) {
    if (!(await this.courses.publishedStep(courseId, stepId))) throw CoursesErrors.stepNotFound()
    await this.progress.markDone(userId, courseId, stepId)
  }
}
