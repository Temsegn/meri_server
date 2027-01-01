import { Injectable, Logger } from '@nestjs/common'
import type { WithdrawalStatus } from '@prisma/client'
import type { AccessUser } from '../../../core/access/access'
import { AuditService } from '../../../core/audit/audit.service'
import { PayoutRefused, type PayoutBank } from '../../../core/chapa/chapa'
import { ChapaService } from '../../../core/chapa/chapa.service'
import type { Db } from '../../../core/database/db'
import { lock } from '../../../core/database/locks'
import { PrismaService } from '../../../core/database/prisma.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { IdentityConfirmation } from '../../../core/security/identity-confirmation'
import { HISTORY_SIZE, SEND_PAYOUT_JOB, type SendPayoutJob, WITHDRAWAL_LIMITS } from '../constants/wallet.constants'
import { WalletErrors } from '../constants/wallet.errors'
import type { WithdrawDto } from '../dto/wallet.dto'
import { withdrawalView } from '../dto/wallet.view'
import { WithdrawalSettled } from '../events/withdrawal-settled.event'
import { WalletEntryRepository } from '../repositories/wallet-entry.repository'
import { PlatformEntryRepository } from '../repositories/platform-entry.repository'
import { WithdrawalRepository } from '../repositories/withdrawal.repository'
import { SettingsService } from '../../settings/services/settings.service'
import { UsersService } from '../../users/services/users.service'
import { WalletCheck } from './wallet-check.service'

const HOUR_MS = 3_600_000

/** Where money can go, in this order: telebirr, Commercial Bank of Ethiopia, Awash Bank. */
const PAYOUT_PLACES = [/^tele ?birr$/i, /commercial bank of ethiopia|^cbe$/i, /^awash( bank)?$/i]
const placeOf = (name: string) => PAYOUT_PLACES.findIndex((pattern) => pattern.test(name.trim()))
/** Chapa's bank list changes rarely; asking once an hour is plenty. */
const BANKS_TTL_MS = HOUR_MS

/**
 * Taking wallet money out through Chapa payouts. Chapa accepts the same reference twice, so the rules are strict:
 * the money is held (a negative entry) in the same transaction as the request, the payout is sent at most once
 * (`pending → sending` is claimed before calling Chapa), and only Chapa's own verify answer settles it. A refusal
 * at sending, or a verified failure, refunds; no answer within 72 hours goes to a super admin, never to a guess.
 */
@Injectable()
export class WithdrawalsService {
  private readonly logger = new Logger(WithdrawalsService.name)
  private bankList?: { banks: PayoutBank[]; at: number }

  constructor(
    private readonly prisma: PrismaService,
    private readonly chapa: ChapaService,
    private readonly jobs: JobQueue,
    private readonly events: EventBus,
    private readonly confirmation: IdentityConfirmation,
    private readonly entries: WalletEntryRepository,
    private readonly withdrawals: WithdrawalRepository,
    private readonly check: WalletCheck,
    private readonly audit: AuditService,
    private readonly platform: PlatformEntryRepository,
    private readonly users: UsersService,
    private readonly settings: SettingsService,
  ) {}

  /** Refused while payouts are off, so no new withdrawal starts; those already made are still sent, settled and refunded. */
  async banks() {
    if (!this.chapa.payoutsEnabled || !(await this.settings.current()).withdrawalsEnabled) throw WalletErrors.unavailable()
    if (!this.bankList || Date.now() - this.bankList.at > BANKS_TTL_MS) {
      const banks = (await this.chapa.banks()).filter((bank) => placeOf(bank.name) >= 0).sort((a, b) => placeOf(a.name) - placeOf(b.name))
      this.bankList = { banks, at: Date.now() }
    }
    return { items: this.bankList.banks }
  }

  async list(userId: string) {
    return { items: (await this.withdrawals.latest(userId, HISTORY_SIZE)).map(withdrawalView) }
  }

  async one(userId: string, id: string) {
    const withdrawal = await this.withdrawals.ofUserById(userId, id)
    if (!withdrawal) throw WalletErrors.notFound()
    return withdrawalView(withdrawal)
  }

  /**
   * The same `requestKey` again (the app lost the answer, or a double tap) returns the withdrawal it already made,
   * so one request can never take money twice; `hasOpen` under the wallet lock stops a second request anyway.
   */
  async request(user: AccessUser, { confirmToken, bankCode, requestKey, accountName, ...dto }: WithdrawDto) {
    await this.confirmation.assert(user, confirmToken)
    if (requestKey) {
      const made = await this.withdrawals.byRequestKey(this.prisma, user.userId, requestKey)
      if (made) return withdrawalView(made)
    }
    const bank = (await this.banks()).items.find((item) => item.code === bankCode)
    if (!bank) throw WalletErrors.unknownBank()
    if (dto.accountNumber.length !== bank.accountLength) throw WalletErrors.badAccount(bank.accountLength)
    // The holder's name is asked by Chapa; the app sends money to the user's own account, so their name is used.
    const holder = accountName ?? (await this.users.find({ id: user.userId }))?.name ?? 'Meri user'

    let problems: string[] = []
    const withdrawal = await this.prisma.$transaction(async (tx) => {
      await lock(tx, `wallet:${user.userId}`)
      const made = requestKey ? await this.withdrawals.byRequestKey(tx, user.userId, requestKey) : null
      if (made) return made
      if (await this.withdrawals.hasOpen(tx, user.userId)) throw WalletErrors.inProgress()
      if ((await this.withdrawals.countSince(tx, user.userId, new Date(Date.now() - 24 * HOUR_MS))) >= WITHDRAWAL_LIMITS.perDay) throw WalletErrors.tooMany()
      // The balance is cross-checked entry by entry before any money leaves.
      const check = await this.check.run(user.userId, tx)
      if (!check.ok) {
        problems = check.problems
        return null
      }
      if (check.balanceSantim < dto.amountSantim) throw WalletErrors.notEnough()
      const created = await this.withdrawals.create(tx, { ...dto, accountName: holder, userId: user.userId, bankCode, bankName: bank.name, requestKey })
      await this.entries.add(tx, { userId: user.userId, amountSantim: -dto.amountSantim, kind: 'withdrawal', source: `withdrawal:${created.id}` })
      await this.jobs.add(SEND_PAYOUT_JOB, { id: created.id } satisfies SendPayoutJob, { tx })
      return created
    })
    if (!withdrawal) {
      await this.audit.record({ actorId: user.userId, action: 'wallet.held', targetId: user.userId, detail: { problems } })
      throw WalletErrors.underReview()
    }
    return withdrawalView(withdrawal)
  }

  /** The background job. Whoever claims `pending` sends; any repeat of this job finds it claimed and does nothing. */
  async send({ id }: SendPayoutJob) {
    const withdrawal = await this.withdrawals.move(this.prisma, id, ['pending'], 'sending')
    if (!withdrawal) return
    try {
      const { amountSantim, bankCode, accountNumber, accountName } = withdrawal
      await this.chapa.transfer({ reference: id, amountSantim, bankCode, accountNumber, accountName })
      await this.withdrawals.move(this.prisma, id, ['sending'], 'sent')
    } catch (error) {
      if (error instanceof PayoutRefused) {
        this.logger.warn(`Withdrawal ${id}: ${error.message}`)
        await this.settle(id, ['sending'], 'failed')
        return
      }
      // The payout may or may not be queued: never send again, let `recheck` ask Chapa.
      this.logger.error(`Withdrawal ${id}: outcome unknown after sending. ${(error as Error).message}`)
    }
  }

  /** Asks Chapa about payouts waiting for an answer; a webhook only makes this happen sooner. */
  async recheck(id?: string) {
    for (const withdrawal of await this.withdrawals.unsettled(new Date(Date.now() - 60_000), 100, id)) {
      const { status, chargeSantim } = await this.chapa.verifyTransfer(withdrawal.id)
      // Chapa's fee for sending it comes out of the platform balance, not the user's.
      const fee = chargeSantim
        ? (tx: Db) => this.platform.add(tx, { kind: 'payout_fee', amountSantim: -chargeSantim, source: `payout-fee:${withdrawal.id}`, userId: withdrawal.userId }).then(() => undefined)
        : undefined
      if (status !== 'unknown') await this.settle(withdrawal.id, ['sending', 'sent'], status === 'success' ? 'paid' : 'failed', status === 'success' ? fee : undefined)
      else if (withdrawal.createdAt.getTime() < Date.now() - WITHDRAWAL_LIMITS.reviewAfterHours * HOUR_MS) {
        await this.withdrawals.move(this.prisma, withdrawal.id, ['sending', 'sent'], 'review')
        this.logger.error(`Withdrawal ${withdrawal.id}: no answer from Chapa in ${WITHDRAWAL_LIMITS.reviewAfterHours} hours; a super admin must check it.`)
      }
    }
  }

  /** Final, once: a failure puts the money back, and the user is told either way. `also` runs in the same transaction. */
  async settle(id: string, from: WithdrawalStatus[], outcome: 'paid' | 'failed', also?: (tx: Db) => Promise<void>) {
    return this.prisma.$transaction(async (tx) => {
      const withdrawal = await this.withdrawals.move(tx, id, from, outcome)
      if (!withdrawal) return null
      const { userId, amountSantim } = withdrawal
      if (outcome === 'failed') await this.entries.add(tx, { userId, amountSantim, kind: 'withdrawal_refund', source: `withdrawal-refund:${id}` })
      await this.events.publish(tx, WithdrawalSettled, { userId, amountSantim, paid: outcome === 'paid' })
      await also?.(tx)
      return withdrawal
    })
  }
}
