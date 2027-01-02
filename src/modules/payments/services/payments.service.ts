import { Injectable, Logger } from '@nestjs/common'
import { toEtb } from '../../../common/money/etb'
import { localPhone } from '../../../common/validation/phone'
import { ChargeRefused } from '../../../core/chapa/chapa'
import { ChapaService } from '../../../core/chapa/chapa.service'
import { lock } from '../../../core/database/locks'
import { PrismaService } from '../../../core/database/prisma.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { SubscriptionsService } from '../../subscriptions/services/subscriptions.service'
import { UsersService } from '../../users/services/users.service'
import { PlatformLedger } from '../../wallet/services/platform-ledger.service'
import { CHARGE_WAIT_MINUTES, CHECKOUTS_PER_HOUR, PAY_WITHIN_HOURS } from '../constants/payments.constants'
import { PaymentsErrors } from '../constants/payments.errors'
import { chapaPayoutWebhookSchema, chapaWebhookSchema, type PayDto } from '../dto/payments.dto'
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
  async checkout(userId: string, plan: string) {
    if (!this.chapa.configured) throw PaymentsErrors.unavailable()
    if ((await this.payments.countSince(userId, new Date(Date.now() - 3_600_000))) >= CHECKOUTS_PER_HOUR) throw PaymentsErrors.tooManyCheckouts()
    const { months, priceSantim } = await this.subscriptions.plan(plan)
    const user = await this.users.find({ id: userId })
    const payment = await this.payments.create({ userId, plan, months, amountSantim: priceSantim })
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

  /**
   * Premium paid in the app: Chapa sends a prompt to the phone and the app waits on GET /payments/:id. The same
   * `requestKey` again returns the same payment; while a prompt waits, no second one is sent; only Chapa's verify
   * answer (asked by the app, the webhook or the recheck job) ever makes it paid.
   */
  async pay(userId: string, { plan, method, phone, requestKey }: PayDto) {
    if (!this.chapa.configured) throw PaymentsErrors.unavailable()
    const made = await this.payments.byRequestKey(userId, requestKey)
    if (made) return this.view(made)
    const { months, priceSantim } = await this.subscriptions.plan(plan)
    const result = await this.prisma.$transaction(async (tx) => {
      await lock(tx, `payment:${userId}`)
      const again = await this.payments.byRequestKey(userId, requestKey, tx)
      if (again) return { again }
      if (await this.payments.openCharge(userId, new Date(Date.now() - CHARGE_WAIT_MINUTES * 60_000), tx)) throw PaymentsErrors.inProgress()
      if ((await this.payments.countSince(userId, new Date(Date.now() - 3_600_000), tx)) >= CHECKOUTS_PER_HOUR) throw PaymentsErrors.tooManyCheckouts()
      return { created: await this.payments.create({ userId, plan, months, amountSantim: priceSantim, method, requestKey }, tx) }
    })
    if (result.again) return this.view(result.again)
    const id = result.created.id
    const user = await this.users.find({ id: userId })
    try {
      await this.chapa.charge({ txRef: id, amountSantim: priceSantim, method, phone: localPhone(phone), email: user?.email })
    } catch (error) {
      if (error instanceof ChargeRefused) {
        await this.payments.settle(this.prisma, id, { status: 'failed' })
        this.logger.warn(`Payment ${id}: ${error.message}`)
        throw PaymentsErrors.chargeRefused()
      }
      // The prompt may or may not have gone out: the payment stays pending and Chapa's verify answer decides.
      this.logger.error(`Payment ${id}: outcome unknown after charging. ${(error as Error).message}`)
    }
    return this.view((await this.payments.findOwn(userId, id))!)
  }

  /** The in-app payment still waiting for the customer, so a reopened app picks it up instead of charging again. */
  async open(userId: string) {
    const payment = await this.payments.openCharge(userId, new Date(Date.now() - PAY_WITHIN_HOURS * 3_600_000))
    return { payment: payment ? this.view(payment) : null }
  }

  private view({ amountSantim, ...payment }: { id: string; plan: string; amountSantim: number; status: string; createdAt: Date; settledAt: Date | null }) {
    return { ...payment, amountEtb: toEtb(amountSantim) }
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
      await this.subscriptions.addPeriod(tx, payment.userId, { plan: payment.plan, months: payment.months }, `payment:${id}`)
      await this.platform.record(tx, { kind: 'premium_payment', amountSantim: payment.amountSantim, source: `payment:${id}`, userId: payment.userId, note: (await this.subscriptions.planNames()).get(payment.plan) })
      const fee = verdict.status === 'success' ? verdict.chargeSantim : undefined
      if (fee) await this.platform.record(tx, { kind: 'payment_fee', amountSantim: -fee, source: `payment-fee:${id}`, userId: payment.userId, note: verdict.reference })
      await this.events.publish(tx, PremiumPurchased, { userId: payment.userId, paymentId: id })
    })
  }
}
