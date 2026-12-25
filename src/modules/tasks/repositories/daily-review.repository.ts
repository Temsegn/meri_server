import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { deleteTombstones } from '../../../core/sync/sync.service'

const reviewFields = { date: true, completed: true, missed: true, wentWell: true, improve: true, updatedAt: true, revision: true, deletedAt: true } as const

export type ReviewAnswers = { completed: string; missed: string; wentWell: string; improve: string }

/** The only code that touches the DailyReview table. Every query is the caller's own: the key starts with userId. */
@Injectable()
export class DailyReviewRepository {
  constructor(private readonly prisma: PrismaService) {}

  stored(db: Db, userId: string, dates: Date[]) {
    return db.dailyReview.findMany({ where: { userId, date: { in: dates } }, select: { date: true, userId: true, updatedAt: true, deletedAt: true } })
  }

  async create(db: Db, userId: string, reviews: (ReviewAnswers & { date: Date; updatedAt: Date })[]) {
    await db.dailyReview.createMany({ data: reviews.map((review) => ({ ...review, userId })) })
  }

  async write(db: Db, key: { userId: string; date: Date }, change: (ReviewAnswers & { updatedAt: Date }) | { deleted: true; updatedAt: Date }) {
    const data = 'deleted' in change ? { updatedAt: change.updatedAt, deletedAt: new Date() } : { ...change, deletedAt: null }
    await db.dailyReview.update({ where: { userId_date: key }, data })
  }

  changedSince(userId: string, since: number, take: number) {
    return this.prisma.dailyReview.findMany({ where: { userId, revision: { gt: since } }, orderBy: { revision: 'asc' }, take, select: reviewFields })
  }

  prune(db: Db, before: Date) {
    return deleteTombstones(db, 'DailyReview', before)
  }
}
