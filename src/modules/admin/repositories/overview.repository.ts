import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../../../core/database/prisma.service'

const appUser = { role: 'USER', deletedAt: null } as const

/** Counts over other modules' tables and the audit log, for the admin site. Only reads, and never a user's own content. */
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

  /** New accounts by Addis Ababa day, from `since` on; days with none are left out. */
  signUps(since: Date) {
    return this.prisma.$queryRaw<{ day: string; count: number }[]>(Prisma.sql`
      SELECT to_char("createdAt" + interval '3 hours', 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
      FROM "User" WHERE "role" = 'USER' AND "createdAt" >= ${since} GROUP BY 1`)
  }

  devices() {
    return this.prisma.deviceToken.count()
  }

  withdrawalsToReview() {
    return this.prisma.withdrawal.count({ where: { status: 'review' } })
  }

  async audit(filter: { action?: string; after?: string }, take: number) {
    const rows = await this.prisma.auditLog.findMany({
      where: filter.action ? { action: { startsWith: `${filter.action}.` } } : undefined,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      ...(filter.after ? { cursor: { id: filter.after }, skip: 1 } : {}),
    })
    const people = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.actorId))] } }, select: { id: true, name: true } })
    const names = new Map(people.map((person) => [person.id, person.name]))
    return rows.map((row) => ({ ...row, actorName: names.get(row.actorId) ?? null }))
  }
}
