import { Injectable, Logger } from '@nestjs/common'
import type { WalletEntryKind } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { PlatformEntryRepository } from '../repositories/platform-entry.repository'
import { WalletEntryRepository } from '../repositories/wallet-entry.repository'
import { WithdrawalRepository } from '../repositories/withdrawal.repository'

/** Money earned elsewhere: each entry's source and amount, to be matched with what really happened. */
export type Credit = { source: string; amountSantim: number }
/** Returns a problem for each credit its module can't account for. */
export type CreditCheck = (db: Db, userId: string, credits: Credit[]) => Promise<string[]>

export type WalletCheckResult = { ok: boolean; balanceSantim: number; problems: string[] }

/**
 * Cross-checks a user's balance before it is shown or spent: every entry must match what caused it. Money earned must
 * match the reward its module paid (each module that credits registers its check) and the same amount taken from the
 * platform balance (admin transfers are confirmed by that alone); money taken out must match a
 * withdrawal of that amount; a refund must match a failed withdrawal. A balance that doesn't add up is held for review.
 */
@Injectable()
export class WalletCheck {
  private readonly logger = new Logger(WalletCheck.name)
  private readonly checks = new Map<WalletEntryKind, CreditCheck>()

  constructor(
    private readonly prisma: PrismaService,
    private readonly entries: WalletEntryRepository,
    private readonly withdrawals: WithdrawalRepository,
    private readonly platform: PlatformEntryRepository,
  ) {}

  /** Called once at startup by each module that credits wallets. */
  register(kind: WalletEntryKind, check: CreditCheck) {
    this.checks.set(kind, check)
  }

  async run(userId: string, db: Db = this.prisma): Promise<WalletCheckResult> {
    const [entries, withdrawals] = await Promise.all([this.entries.all(userId, db), this.withdrawals.ofUser(db, userId)])
    const problems: string[] = []
    const bySource = new Map(entries.map((entry) => [entry.source, entry]))
    const byId = new Map(withdrawals.map((withdrawal) => [withdrawal.id, withdrawal]))

    for (const withdrawal of withdrawals) {
      if (bySource.get(`withdrawal:${withdrawal.id}`)?.amountSantim !== -withdrawal.amountSantim) problems.push(`withdrawal ${withdrawal.id}: money not held`)
      const refund = bySource.get(`withdrawal-refund:${withdrawal.id}`)
      if ((withdrawal.status === 'failed') !== Boolean(refund)) problems.push(`withdrawal ${withdrawal.id}: refund doesn't match its status`)
    }

    const credits = new Map<WalletEntryKind, typeof entries>()
    for (const entry of entries) {
      if (entry.kind === 'withdrawal') {
        const withdrawal = byId.get(entry.source.replace(/^withdrawal:/, ''))
        if (!withdrawal || entry.amountSantim !== -withdrawal.amountSantim) problems.push(`entry ${entry.source}: no matching withdrawal`)
      } else if (entry.kind === 'withdrawal_refund') {
        const withdrawal = byId.get(entry.source.replace(/^withdrawal-refund:/, ''))
        if (!withdrawal || withdrawal.status !== 'failed' || entry.amountSantim !== withdrawal.amountSantim) problems.push(`entry ${entry.source}: no matching failed withdrawal`)
      } else if (entry.amountSantim <= 0) {
        problems.push(`entry ${entry.source}: a reward that isn't positive`)
      } else {
        credits.set(entry.kind, [...(credits.get(entry.kind) ?? []), entry])
      }
    }

    for (const [kind, list] of credits) {
      const check = this.checks.get(kind)
      if (check) problems.push(...(await check(db, userId, list)))
      else if (kind !== 'admin_transfer') problems.push(...list.map((entry) => `entry ${entry.source}: nothing can confirm a ${kind}`))
    }
    const earned = [...credits.values()].flat()
    const paidByPlatform = new Map((await this.platform.bySources(db, earned.map((entry) => entry.source))).map((entry) => [entry.source, entry.amountSantim]))
    for (const entry of earned) {
      if (paidByPlatform.get(entry.source) !== -entry.amountSantim) problems.push(`entry ${entry.source}: not taken from the platform balance`)
    }

    const balanceSantim = entries.reduce((sum, entry) => sum + entry.amountSantim, 0)
    if (balanceSantim < 0) problems.push('balance below zero')
    if (problems.length) this.logger.error(`Wallet of ${userId} doesn't add up: ${problems.join('; ')}`)
    return { ok: problems.length === 0, balanceSantim, problems }
  }
}
