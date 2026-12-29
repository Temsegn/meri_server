import { Injectable, Logger } from '@nestjs/common'
import type { PremiumPlan } from '@prisma/client'
import { toEtb } from '../../../common/money/etb'
import { localPhone } from '../../../common/validation/phone'
import { ChapaService } from '../../../core/chapa/chapa.service'
import { PrismaService } from '../../../core/database/prisma.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { SubscriptionsService } from '../../subscriptions/services/subscriptions.service'
import { UsersService } from '../../users/services/users.service'
import { PlatformLedger } from '../../wallet/services/platform-ledger.service'
import { CHECKOUTS_PER_HOUR, PAY_WITHIN_HOURS } from '../constants/payments.constants'
import { PaymentsErrors } from '../constants/payments.errors'
import { chapaPayoutWebhookSchema, chapaWebhookSchema } from '../dto/payments.dto'
import { PayoutReported } from '../events/payout-reported.event'
import { PremiumPurchased } from '../events/premium-purchased.event'
import { PaymentRepository } from '../repositories/payment.repository'

/**
 * Premium bought through Chapa. A payment counts only when Chapa itself confirms it, for the exact amount, in ETB, in
 * the same mode (test or live) as this server: a webhook or the app returning from the payment page is only a reason
 * to ask. Marking it paid, adding the Premium time and announcing `PremiumPurchased` happen in one transaction, once.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentRepository,
    private readonly chapa: ChapaService,
    private readonly users: UsersService,
    private readonly subscriptions: SubscriptionsService,
    private readonly events: EventBus,
    private readonly platform: PlatformLedger,
  ) {}

  /** Starts a payment at the plan's current price and returns Chapa's payment page for the app to open. */
  async checkout(userId: string, plan: PremiumPlan) {
    if (!this.chapa.configured) throw PaymentsErrors.unavailable()
    if ((await this.payments.countSince(userId, new Date(Date.now() - 3_600_000))) >= CHECKOUTS_PER_HOUR) throw PaymentsErrors.tooManyCheckouts()
    const { months, priceSantim } = await this.subscriptions.plan(plan)
    const user = await this.users.find({ id: userId })
    const payment = await this.payments.create({ userId, plan, amountSantim: priceSantim })
    try {
      const checkoutUrl = await this.chapa.checkout({
        txRef: payment.id,
        amountSantim: priceSantim,
        phone: user?.phone ? localPhone(user.phone) : undefined,
        email: user?.email,
        description: `Premium for ${months} months`,
      })
      return { paymentId: payment.id, checkoutUrl }
    } catch (error) {
      await this.payments.settle(this.prisma, payment.id, { status: 'failed' })
      this.logger.error(`Checkout ${payment.id} failed: ${(error as Error).message}`)
      throw PaymentsErrors.providerFailed()
    }
  }

  /** The app calls this after the payment page closes; a payment still pending is confirmed with Chapa first. */
  async find(userId: string, id: string) {
    const found = await this.payments.findOwn(userId, id)
    if (!found) throw PaymentsErrors.notFound()
    if (found.status === 'pending' && this.chapa.configured) await this.confirm(id)
    const { amountSantim, ...payment } = (await this.payments.findOwn(userId, id)) ?? found
    return { ...payment, amountEtb: toEtb(amountSantim) }
  }

  /** Chapa telling us something happened: a payment is confirmed here, a payout is passed on. Anything else is ignored. */
  async webhook(rawBody: Buffer | undefined, headers: Record<string, string | string[] | undefined>, body: unknown) {
    if (!rawBody || !this.chapa.isSigned(rawBody, headers)) throw PaymentsErrors.badSignature()
    if (!this.chapa.configured) return
    const payout = chapaPayoutWebhookSchema.safeParse(body)
    if (payout.success) return this.prisma.$transaction((tx) => this.events.publish(tx, PayoutReported, { reference: payout.data.reference }))
    const event = chapaWebhookSchema.safeParse(body)
    if (event.success) await this.confirm(event.data.tx_ref)
  }

  /**
   * Asks Chapa for a pending payment's outcome and settles it. Safe to call any number of times from anywhere: only
   * the first settle wins. A payment still unpaid after 24 hours is closed as failed.
   */
  async confirm(id: string) {
    const payment = await this.payments.find(id)
    if (!payment || payment.status !== 'pending') return
    const verdict = await this.chapa.verify(id)
    if (verdict.status === 'pending') {
      if (payment.createdAt.getTime() < Date.now() - PAY_WITHIN_HOURS * 3_600_000) await this.payments.settle(this.prisma, id, { status: 'failed' })
      return
    }
    const genuine =
      verdict.status === 'success' && verdict.amountSantim === payment.amountSantim && verdict.currency === 'ETB' && (verdict.mode ?? this.chapa.mode) === this.chapa.mode
    if (verdict.status === 'success' && !genuine) this.logger.error(`Payment ${id}: Chapa reports a different amount, currency or mode; not accepted.`)
    await this.prisma.$transaction(async (tx) => {
      if (!(await this.payments.settle(tx, id, { status: genuine ? 'paid' : 'failed', chapaRef: verdict.reference }))) return
      if (!genuine) return
      await this.subscriptions.addPeriod(tx, payment.userId, { plan: payment.plan }, `payment:${id}`)
      await this.platform.record(tx, { kind: 'premium_payment', amountSantim: payment.amountSantim, source: `payment:${id}`, userId: payment.userId })
      const fee = verdict.status === 'success' ? verdict.chargeSantim : undefined
      if (fee) await this.platform.record(tx, { kind: 'payment_fee', amountSantim: -fee, source: `payment-fee:${id}`, userId: payment.userId })
      await this.events.publish(tx, PremiumPurchased, { userId: payment.userId, paymentId: id })
    })
  }
}
