import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../../../core/database/prisma.service'
import type { ListUsersQuery } from '../dto/overview.dto'

type Show = ListUsersQuery['show']
export type Person = { id: string; name: string; email: string; phone: string | null; createdAt: Date; premiumUntil: Date | null; status: 'active' | 'suspended' | 'deleted' }

const LINES = 50

/** App users with their Premium, a user's money, and the admin team: reads over other modules' tables. */
@Injectable()
export class PeopleRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** One page, newest first, and how many users each filter has for the same search. */
  async list({ search, show, page }: ListUsersQuery, size: number) {
    const people = Prisma.sql`
      SELECT u."id", u."name", u."email", u."phone", u."createdAt", p."until" AS "premiumUntil",
        CASE WHEN u."deletedAt" IS NOT NULL THEN 'deleted' WHEN u."suspendedAt" IS NOT NULL THEN 'suspended' ELSE 'active' END AS status
      FROM "User" u LEFT JOIN (SELECT "userId", MAX("endsAt") AS "until" FROM "PremiumPeriod" WHERE "endsAt" > ${new Date()} GROUP BY 1) p ON p."userId" = u."id"
      WHERE u."role" = 'USER' AND ${this.matches(search)}`
    const is: Record<Show, Prisma.Sql> = {
      all: Prisma.sql`true`,
      premium: Prisma.sql`x."premiumUntil" IS NOT NULL AND x.status <> 'deleted'`,
      free: Prisma.sql`x."premiumUntil" IS NULL AND x.status = 'active'`,
      suspended: Prisma.sql`x.status = 'suspended'`,
    }
    const [items, [counts]] = await Promise.all([
      this.prisma.$queryRaw<Person[]>`SELECT * FROM (${people}) x WHERE ${is[show]} ORDER BY x."createdAt" DESC, x."id" DESC LIMIT ${size} OFFSET ${(page - 1) * size}`,
      this.prisma.$queryRaw<Record<Show, number>[]>`
        SELECT COUNT(*)::int AS "all", COUNT(*) FILTER (WHERE ${is.premium})::int AS premium, COUNT(*) FILTER (WHERE ${is.free})::int AS free,
          COUNT(*) FILTER (WHERE ${is.suspended})::int AS suspended FROM (${people}) x`,
    ])
    return { items, counts }
  }

  /** Deleted accounts are found only by searching. Text that looks like a phone number (0911…, +251 911…) searches numbers; anything else names and emails. */
  private matches(search?: string) {
    if (!search) return Prisma.sql`u."deletedAt" IS NULL`
    const like = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`
    if (/^[\d\s+()-]+$/.test(search)) return Prisma.sql`u."phone" LIKE ${like(search.replace(/\D/g, '').replace(/^(251|0)/, ''))}`
    return Prisma.sql`(u."name" ILIKE ${like(search)} OR u."email" LIKE ${like(search.toLowerCase())})`
  }

  /** A user's latest payments, rewards and withdrawals. Never their own finance records. */
  async money(userId: string) {
    const latest = { where: { userId }, orderBy: { createdAt: 'desc' as const }, take: LINES }
    const [payments, rewards, withdrawals] = await Promise.all([
      this.prisma.payment.findMany({ ...latest, select: { id: true, plan: true, amountSantim: true, status: true, createdAt: true } }),
      this.prisma.platformEntry.findMany({
        ...latest,
        where: { userId, kind: { in: ['invite_reward', 'youtube_reward', 'admin_transfer'] } },
        select: { id: true, kind: true, note: true, amountSantim: true, createdAt: true },
      }),
      this.prisma.withdrawal.findMany({ ...latest, select: { id: true, bankName: true, accountNumber: true, amountSantim: true, status: true, createdAt: true } }),
    ])
    return { payments, rewards, withdrawals }
  }

  admins() {
    return this.prisma.user.findMany({
      where: { role: 'SUPER_ADMIN', deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, email: true, createdAt: true },
    })
  }

  /** Invites still waiting, without the links that only reset an admin's password. */
  invites(adminEmails: string[]) {
    return this.prisma.adminInvite.findMany({
      where: { acceptedAt: null, expiresAt: { gt: new Date() }, email: { notIn: adminEmails } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, email: true, createdAt: true, invitedById: true },
    })
  }
}
