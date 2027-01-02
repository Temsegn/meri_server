import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import type { PlatformEntryKind } from '@prisma/client'
import type { AccessUser } from '../../../core/access/access'
import { AuditService } from '../../../core/audit/audit.service'
import type { Db } from '../../../core/database/db'
import { lock } from '../../../core/database/locks'
import { PrismaService } from '../../../core/database/prisma.service'
import { IdentityConfirmation } from '../../../core/security/identity-confirmation'
import { UsersService } from '../../users/services/users.service'
import { WalletErrors } from '../constants/wallet.errors'
import type { ListPlatformQuery, TransferDto } from '../dto/platform.dto'
import { type NewPlatformEntry, PlatformEntryRepository } from '../repositories/platform-entry.repository'
import { WalletEntryRepository } from '../repositories/wallet-entry.repository'

const PAGE_SIZE = 50
const total = (totals: { kind: PlatformEntryKind; _sum: { amountSantim: number | null } }[], kind: PlatformEntryKind) =>
  Math.abs(totals.find((row) => row.kind === kind)?._sum.amountSantim ?? 0)

/**
 * The platform's own money. Premium payments add to it; rewards and admin transfers paid into users' wallets, and
 * Chapa's fees, take from it. Users' withdrawals don't: that money already left the platform when it was paid to them.
 */
@Injectable()
export class PlatformLedger {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entries: PlatformEntryRepository,
    private readonly wallet: WalletEntryRepository,
    private readonly users: UsersService,
    private readonly confirmation: IdentityConfirmation,
    private readonly audit: AuditService,
  ) {}

  /** Inside the caller's transaction, once per source. */
  record(tx: Db, entry: NewPlatformEntry) {
    return this.entries.add(tx, entry)
  }

  async summary() {
    const [balanceSantim, totals, owedToUsersSantim, paidOutSantim] = await Promise.all([
      this.entries.balance(),
      this.entries.totals(),
      this.wallet.totalBalance(),
      this.wallet.totalWithdrawn(),
    ])
    return {
      balanceSantim,
      premiumPaymentsSantim: total(totals, 'premium_payment'),
      inviteRewardsSantim: total(totals, 'invite_reward'),
      youtubeRewardsSantim: total(totals, 'youtube_reward'),
      adminTransfersSantim: total(totals, 'admin_transfer'),
      chapaFeesSantim: total(totals, 'payment_fee') + total(totals, 'payout_fee'),
      /** What users have in their wallets and may withdraw. */
      owedToUsersSantim,
      /** Withdrawals in progress or paid. */
      paidOutSantim,
    }
  }

  async list({ cursor, ...where }: ListPlatformQuery) {
    const rows = await this.entries.list(where, cursor, PAGE_SIZE + 1)
    const page = rows.slice(0, PAGE_SIZE)
    const names = await this.users.names(page.map((row) => row.userId))
    // Counting down from the newest entry gives each its balance, but only when none is filtered out.
    let balance = page.length && !where.kind && !where.userId ? await this.entries.balanceAt(page[0]) : null
    const items = page.map((row) => {
      const balanceSantim = balance
      if (balance !== null) balance -= row.amountSantim
      return { ...row, userName: row.userId && (names.get(row.userId) ?? null), balanceSantim }
    })
    return { items, nextCursor: rows.length > PAGE_SIZE ? page[page.length - 1].id : null }
  }

  /** From the platform balance into an app user's wallet, after the admin's password; audited with the reason. */
  async transfer(admin: AccessUser, userId: string, { amountSantim, reason, confirmToken }: TransferDto) {
    await this.confirmation.assert(admin, confirmToken)
    const user = await this.users.find({ id: userId })
    if (user?.role !== 'USER') throw WalletErrors.noSuchUser()
    const source = `admin-transfer:${randomUUID()}`
    return this.prisma.$transaction(async (tx) => {
      await lock(tx, 'platform')
      if ((await this.entries.balance(tx)) < amountSantim) throw WalletErrors.platformTooLow()
      await this.entries.add(tx, { kind: 'admin_transfer', amountSantim: -amountSantim, source, userId, note: reason })
      await this.wallet.add(tx, { userId, amountSantim, kind: 'admin_transfer', source })
      await this.audit.record({ actorId: admin.userId, action: 'wallet.transfer', targetId: userId, detail: { amountSantim, reason, source } }, tx)
      return { userId, amountSantim, source, platformBalanceSantim: await this.entries.balance(tx) }
    })
  }
}
