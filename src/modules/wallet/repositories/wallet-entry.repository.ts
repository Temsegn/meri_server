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

  /** Every entry of a user, for the balance check. */
  all(userId: string, db: Db = this.prisma) {
    return db.walletEntry.findMany({ where: { userId }, select: { kind: true, source: true, amountSantim: true } })
  }

  /** What all users together have in their wallets. */
  async totalBalance() {
    const { _sum } = await this.prisma.walletEntry.aggregate({ _sum: { amountSantim: true } })
    return _sum.amountSantim ?? 0
  }

  /** Money taken out of wallets for withdrawals, net of refunds. */
  async totalWithdrawn() {
    const { _sum } = await this.prisma.walletEntry.aggregate({ where: { kind: { in: ['withdrawal', 'withdrawal_refund'] } }, _sum: { amountSantim: true } })
    return -(_sum.amountSantim ?? 0)
  }
}
