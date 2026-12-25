import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'

/** The only code that touches the CourseStepDone table. */
@Injectable()
export class CourseProgressRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Finishing a step twice is fine. */
  async markDone(userId: string, courseId: string, stepId: string) {
    await this.prisma.courseStepDone.createMany({ data: [{ userId, courseId, stepId }], skipDuplicates: true })
  }

  /** The user's finished steps, in one course or all. */
  doneSteps(userId: string, courseId?: string) {
    return this.prisma.courseStepDone.findMany({ where: { userId, courseId }, select: { stepId: true, courseId: true } })
  }
}
