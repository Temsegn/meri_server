import { Injectable } from '@nestjs/common'
import type { PremiumPlan } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

const period = { plan: true, startsAt: true, endsAt: true } as const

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

  create(db: Db, data: { userId: string; plan: PremiumPlan; startsAt: Date; endsAt: Date; source: string }) {
    return db.premiumPeriod.create({ data, select: period })
  }

  /** Newest first. */
  history(userId: string, take: number) {
    return this.prisma.premiumPeriod.findMany({ where: { userId }, orderBy: { endsAt: 'desc' }, take, select: period })
  }
}
