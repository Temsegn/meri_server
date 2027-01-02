import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../../../core/database/prisma.service'
import type { Window } from '../constants/period'

const appUser = { role: 'USER', deletedAt: null } as const

/** What the first page counts over time. Each is a list of moments and amounts (1 for a user, santim for money). */
const FACTS = {
  users: Prisma.sql`SELECT "createdAt" AS at, 1 AS n FROM "User" WHERE "role" = 'USER'`,
  premium: Prisma.sql`SELECT COALESCE("settledAt", "createdAt") AS at, "amountSantim" AS n FROM "Payment" WHERE "status" = 'paid'`,
  withdrawals: Prisma.sql`SELECT "createdAt" AS at, "amountSantim" AS n FROM "Withdrawal" WHERE "status" <> 'failed'`,
  rewards: Prisma.sql`SELECT "createdAt" AS at, -"amountSantim" AS n FROM "PlatformEntry" WHERE "kind" IN ('invite_reward', 'youtube_reward')`,
} as const
export type Fact = keyof typeof FACTS
export const FACT_NAMES = Object.keys(FACTS) as Fact[]
/** The same with the moment in milliseconds. */
const inMs = (fact: Fact) => Prisma.sql`(SELECT EXTRACT(EPOCH FROM f.at)::float8 * 1000 AS ms, f.n FROM (${FACTS[fact]}) f) m`

/** Counts over other modules' tables, for the admin site's first page. Only reads, and never a user's own content. */
@Injectable()
export class OverviewRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Who a message reaches, by app language: usable app users. */
  async audience() {
    const rows = await this.prisma.user.groupBy({ by: ['language'], where: { ...appUser, suspendedAt: null }, _count: true })
    const of = (language: 'en' | 'am') => rows.find((row) => row.language === language)?._count ?? 0
    return { all: of('en') + of('am'), en: of('en'), am: of('am') }
  }

  suspended() {
    return this.prisma.user.count({ where: { ...appUser, suspendedAt: { not: null } } })
  }

  async premium() {
    const now = new Date()
    const [{ count }] = await this.prisma.$queryRaw<{ count: number }[]>`
      SELECT COUNT(DISTINCT p."userId")::int AS count FROM "PremiumPeriod" p JOIN "User" u ON u."id" = p."userId"
      WHERE p."startsAt" <= ${now} AND p."endsAt" > ${now} AND u."deletedAt" IS NULL`
    return count
  }

  devices() {
    return this.prisma.deviceToken.count()
  }

  async withdrawalsToReview() {
    const { _count, _sum } = await this.prisma.withdrawal.aggregate({ where: { status: 'review' }, _count: true, _sum: { amountSantim: true } })
    return { count: _count, santim: _sum.amountSantim ?? 0 }
  }

  /** How long each money list is. */
  async moneyCounts() {
    const [entries, payments, paidPayments, withdrawals] = await Promise.all([
      this.prisma.platformEntry.count(),
      this.prisma.payment.count(),
      this.prisma.payment.count({ where: { status: 'paid' } }),
      this.prisma.withdrawal.count(),
    ])
    return { entries, payments, paidPayments, withdrawals }
  }

  newFeedback() {
    return this.prisma.feedback.count({ where: { doneAt: null } })
  }

  draftCourses() {
    return this.prisma.course.count({ where: { published: false } })
  }

  /** When the first of any fact happened, in milliseconds. */
  async oldest() {
    const all = Prisma.join(FACT_NAMES.map((fact) => Prisma.sql`SELECT MIN(f.at) AS at FROM (${FACTS[fact]}) f`), ' UNION ALL ')
    const [{ ms }] = await this.prisma.$queryRaw<{ ms: number | null }[]>`SELECT EXTRACT(EPOCH FROM MIN(a.at))::float8 * 1000 AS ms FROM (${all}) a`
    return ms
  }

  /** One fact in a window: the sum, how many, how many today, and the sum just before the window. */
  async totals(fact: Fact, { start, today, before }: Window) {
    const [from, to] = before ?? [0, 0]
    const [row] = await this.prisma.$queryRaw<{ total: number; count: number; today: number; before: number }[]>`
      SELECT COALESCE(SUM(m.n) FILTER (WHERE m.ms >= ${start}::float8), 0)::float8 AS total,
        COUNT(*) FILTER (WHERE m.ms >= ${start}::float8)::int AS count,
        COUNT(*) FILTER (WHERE m.ms >= ${today}::float8)::int AS today,
        COALESCE(SUM(m.n) FILTER (WHERE m.ms >= ${from}::float8 AND m.ms < ${to}::float8), 0)::float8 AS before
      FROM ${inMs(fact)}`
    return { ...row, before: before && row.before }
  }

  /** The chart's points: the sum in each step. */
  async points(fact: Fact, { first, step, points }: Window) {
    const rows = await this.prisma.$queryRaw<{ point: number; value: number }[]>`
      SELECT FLOOR((m.ms - ${first}::float8) / ${step}::float8)::int AS point, SUM(m.n)::float8 AS value
      FROM ${inMs(fact)} WHERE m.ms >= ${first}::float8 GROUP BY 1`
    const values = Array.from({ length: points }, () => 0)
    for (const row of rows) if (row.point < points) values[row.point] = row.value
    return values
  }
}
