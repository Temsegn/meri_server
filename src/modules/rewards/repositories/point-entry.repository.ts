import { Injectable } from '@nestjs/common'
import type { PointEntryKind } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

/** The only code that touches the PointEntry table. */
@Injectable()
export class PointEntryRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Returns whether it was added: an entry for a source already recorded is skipped. */
  async add(db: Db, entry: { userId: string; points: number; kind: PointEntryKind; source: string }) {
    const { count } = await db.pointEntry.createMany({ data: [entry], skipDuplicates: true })
    return count === 1
  }

  countSince(userId: string, kind: PointEntryKind, since: Date, db: Db = this.prisma) {
    return db.pointEntry.count({ where: { userId, kind, createdAt: { gte: since } } })
  }

  async balance(userId: string) {
    const { _sum } = await this.prisma.pointEntry.aggregate({ where: { userId }, _sum: { points: true } })
    return _sum.points ?? 0
  }

  latest(userId: string, take: number) {
    return this.prisma.pointEntry.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      select: { id: true, kind: true, points: true, createdAt: true },
    })
  }
}
