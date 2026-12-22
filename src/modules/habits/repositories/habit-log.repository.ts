import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

export const logFields = { habitId: true, date: true, value: true, updatedAt: true, revision: true, deletedAt: true } as const

/** The only code that touches the HabitLog table. */
@Injectable()
export class HabitLogRepository {
  constructor(private readonly prisma: PrismaService) {}

  stored(db: Db, habitIds: string[], dates: Date[]) {
    return db.habitLog.findMany({
      where: { habitId: { in: habitIds }, date: { in: dates } },
      select: { habitId: true, date: true, userId: true, updatedAt: true, deletedAt: true },
    })
  }

  async create(db: Db, logs: { habitId: string; date: Date; userId: string; value: number; updatedAt: Date }[]) {
    await db.habitLog.createMany({ data: logs })
  }

  async write(db: Db, key: { habitId: string; date: Date }, change: { value: number; updatedAt: Date } | { deleted: true; updatedAt: Date }) {
    const data = 'deleted' in change ? { updatedAt: change.updatedAt, deletedAt: new Date() } : { ...change, deletedAt: null }
    await db.habitLog.update({ where: { habitId_date: key }, data })
  }

  /** A deleted habit takes its days with it, so the user's other phones drop them too. */
  async markDeletedFor(db: Db, habitIds: string[], updatedAt: Date) {
    await db.habitLog.updateMany({ where: { habitId: { in: habitIds }, deletedAt: null }, data: { updatedAt, deletedAt: new Date() } })
  }

  changedSince(userId: string, since: number, take: number) {
    return this.prisma.habitLog.findMany({ where: { userId, revision: { gt: since } }, orderBy: { revision: 'asc' }, take, select: logFields })
  }

  async prune(db: Db, before: Date) {
    const [row] = await db.$queryRaw<{ top: bigint | null }[]>`
      WITH gone AS (DELETE FROM "HabitLog" WHERE "deletedAt" < ${before} RETURNING revision) SELECT max(revision) AS top FROM gone`
    return row.top
  }
}
