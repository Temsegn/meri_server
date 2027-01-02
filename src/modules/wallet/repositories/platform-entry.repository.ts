import { Injectable } from '@nestjs/common'
import type { PlatformEntryKind } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

export type NewPlatformEntry = { kind: PlatformEntryKind; amountSantim: number; source: string; userId?: string; note?: string }

/** The only code that touches the PlatformEntry table. */
@Injectable()
export class PlatformEntryRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Returns whether it was added: an entry for a source already recorded is skipped. */
  async add(db: Db, entry: NewPlatformEntry) {
    const { count } = await db.platformEntry.createMany({ data: [entry], skipDuplicates: true })
    return count === 1
  }

  async balance(db: Db = this.prisma) {
    const { _sum } = await db.platformEntry.aggregate({ _sum: { amountSantim: true } })
    return _sum.amountSantim ?? 0
  }

  /** The balance just after this entry, in the order of `list`. */
  async balanceAt({ id, createdAt }: { id: string; createdAt: Date }) {
    const { _sum } = await this.prisma.platformEntry.aggregate({
      where: { OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lte: id } }] },
      _sum: { amountSantim: true },
    })
    return _sum.amountSantim ?? 0
  }

  totals() {
    return this.prisma.platformEntry.groupBy({ by: ['kind'], _sum: { amountSantim: true } })
  }

  bySources(db: Db, sources: string[]) {
    return db.platformEntry.findMany({ where: { source: { in: sources } }, select: { source: true, amountSantim: true } })
  }

  list(where: { kind?: PlatformEntryKind; userId?: string }, cursor: string | undefined, take: number) {
    return this.prisma.platformEntry.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, kind: true, amountSantim: true, source: true, userId: true, note: true, createdAt: true },
    })
  }
}
