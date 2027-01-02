import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

const period = { plan: true, startsAt: true, endsAt: true } as const

/** A user's last period, the end of their current run of Premium. */
type RunEnd = { userId: string; endsAt: Date }

/** The only code that touches the PremiumPeriod table. */
@Injectable()
export class PremiumPeriodRepository {
  constructor(private readonly prisma: PrismaService) {}

  findBySource(db: Db, source: string) {
    return db.premiumPeriod.findUnique({ where: { source }, select: period })
  }

  /** When the user's last period ends, or null if they never had Premium. */
  async lastEnd(db: Db, userId: string) {
    const last = await db.premiumPeriod.findFirst({ where: { userId }, orderBy: { endsAt: 'desc' }, select: { endsAt: true } })
    return last?.endsAt ?? null
  }

  create(db: Db, data: { userId: string; plan: string | null; startsAt: Date; endsAt: Date; source: string }) {
    return db.premiumPeriod.create({ data, select: period })
  }

  /** How many times each plan was paid for: one period for each payment. */
  async countByPlan() {
    const rows = await this.prisma.premiumPeriod.groupBy({ by: ['plan'], where: { plan: { not: null } }, _count: true })
    return new Map(rows.map((row) => [row.plan, row._count]))
  }

  /** Newest first. */
  history(userId: string, take: number) {
    return this.prisma.premiumPeriod.findMany({ where: { userId }, orderBy: { endsAt: 'desc' }, take, select: period })
  }

  /** Cuts every period still running or waiting at `now`, keeping them in the history. Returns how many changed. */
  async endAt(db: Db, userId: string, now: Date) {
    await db.premiumPeriod.updateMany({ where: { userId, startsAt: { gt: now } }, data: { startsAt: now } })
    const { count } = await db.premiumPeriod.updateMany({ where: { userId, endsAt: { gt: now } }, data: { endsAt: now } })
    return count
  }

  /** Runs whose last period ends in (from, to] and weren't announced as ending. */
  runsEnding(from: Date, to: Date, take: number) {
    return this.prisma.$queryRaw<RunEnd[]>`
      SELECT DISTINCT ON (p."userId") p."userId", p."endsAt" FROM "PremiumPeriod" p
      WHERE p."endsAt" > ${from} AND p."endsAt" <= ${to} AND p."endingNoticeAt" IS NULL
        AND NOT EXISTS (SELECT 1 FROM "PremiumPeriod" q WHERE q."userId" = p."userId" AND q."endsAt" > p."endsAt")
      ORDER BY p."userId", p."endsAt" DESC LIMIT ${take}`
  }

  /** Runs whose last period ended in (from, to] and weren't announced as ended. */
  runsEnded(from: Date, to: Date, take: number) {
    return this.prisma.$queryRaw<RunEnd[]>`
      SELECT DISTINCT ON (p."userId") p."userId", p."endsAt" FROM "PremiumPeriod" p
      WHERE p."endsAt" > ${from} AND p."endsAt" <= ${to} AND p."endedNoticeAt" IS NULL
        AND NOT EXISTS (SELECT 1 FROM "PremiumPeriod" q WHERE q."userId" = p."userId" AND q."endsAt" > p."endsAt")
      ORDER BY p."userId", p."endsAt" DESC LIMIT ${take}`
  }

  /** Marks a run's notice as sent. False if another run of the job marked it first. */
  async markEnding(db: Db, run: RunEnd) {
    const { count } = await db.premiumPeriod.updateMany({ where: { userId: run.userId, endsAt: { lte: run.endsAt }, endingNoticeAt: null }, data: { endingNoticeAt: new Date() } })
    return count > 0
  }

  async markEnded(db: Db, run: RunEnd) {
    const { count } = await db.premiumPeriod.updateMany({ where: { userId: run.userId, endsAt: { lte: run.endsAt }, endedNoticeAt: null }, data: { endedNoticeAt: new Date() } })
    return count > 0
  }
}
