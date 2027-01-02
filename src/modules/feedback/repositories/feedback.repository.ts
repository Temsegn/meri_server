import { Injectable } from '@nestjs/common'
import type { FeedbackKind } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

const fields = { id: true, userId: true, kind: true, text: true, doneAt: true, reply: true, createdAt: true } as const

/** The only code that touches the Feedback table. */
@Injectable()
export class FeedbackRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(db: Db, data: { userId: string; kind: FeedbackKind; text: string }) {
    return db.feedback.create({ data, select: { id: true, kind: true, text: true, createdAt: true } })
  }

  countSince(db: Db, userId: string, since: Date) {
    return db.feedback.count({ where: { userId, createdAt: { gte: since } } })
  }

  /** Newest first. `after` is the last id of the previous page. */
  list({ done, kind }: { done?: boolean; kind?: FeedbackKind }, after: string | undefined, take: number) {
    return this.prisma.feedback.findMany({
      where: { kind, doneAt: done === undefined ? undefined : done ? { not: null } : null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      select: fields,
    })
  }

  async counts() {
    const [all, open] = await Promise.all([this.prisma.feedback.count(), this.prisma.feedback.count({ where: { doneAt: null } })])
    return { new: open, done: all - open, all }
  }

  find(db: Db, id: string) {
    return db.feedback.findUnique({ where: { id }, select: fields })
  }

  update(db: Db, id: string, data: { doneAt: Date | null; reply?: string }) {
    return db.feedback.update({ where: { id }, data, select: fields })
  }
}
