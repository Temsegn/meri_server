import { Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import { PrismaService } from '../../../core/database/prisma.service'
import { ACTIVITY, type Area, AREAS, areaOf } from '../constants/activity'

/** Reads the audit log; core's AuditService is the only code that writes it. */
@Injectable()
export class AuditRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Newest first. `after` is the last id of the previous page. */
  list({ area, ...who }: { area?: Area; actorId?: string; userId?: string }, after: string | undefined, take: number) {
    return this.prisma.auditLog.findMany({
      where: this.where(who, area),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
    })
  }

  /** How many there are in each area. */
  async counts(who: { actorId?: string; userId?: string }) {
    const rows = await this.prisma.auditLog.groupBy({ by: ['action'], where: this.where(who), _count: true })
    const counts: Partial<Record<Area, number>> = {}
    for (const row of rows) {
      const area = areaOf(row.action)
      if (area) counts[area] = (counts[area] ?? 0) + row._count
    }
    return counts
  }

  /** How much each admin did, and the last thing. */
  async byActor() {
    const where = { action: { in: ACTIVITY } }
    const [counts, latest] = await Promise.all([
      this.prisma.auditLog.groupBy({ by: ['actorId'], where, _count: true }),
      this.prisma.auditLog.findMany({ where, orderBy: [{ actorId: 'asc' }, { createdAt: 'desc' }], distinct: ['actorId'] }),
    ])
    return new Map(counts.map((row) => [row.actorId, { actions: row._count, last: latest.find((one) => one.actorId === row.actorId) ?? null }]))
  }

  private where({ actorId, userId }: { actorId?: string; userId?: string }, area?: Area): Prisma.AuditLogWhereInput {
    return {
      actorId,
      action: { in: area ? [...AREAS[area]] : ACTIVITY },
      ...(userId ? { OR: [{ targetId: userId }, { detail: { path: ['userId'], equals: userId } }] } : {}),
    }
  }
}
