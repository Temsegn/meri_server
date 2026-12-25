import { Injectable } from '@nestjs/common'
import type { WalletEntryKind } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

/** The only code that touches the WalletEntry table. */
@Injectable()
export class WalletEntryRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Returns whether it was added: an entry for a source already recorded is skipped. */
  async add(db: Db, entry: { userId: string; amountSantim: number; kind: WalletEntryKind; source: string }) {
    const { count } = await db.walletEntry.createMany({ data: [entry], skipDuplicates: true })
    return count === 1
  }

  async balance(userId: string, db: Db = this.prisma) {
    const { _sum } = await db.walletEntry.aggregate({ where: { userId }, _sum: { amountSantim: true } })
    return _sum.amountSantim ?? 0
  }

  latest(userId: string, take: number) {
    return this.prisma.walletEntry.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      select: { id: true, kind: true, amountSantim: true, createdAt: true },
    })
  }
}
