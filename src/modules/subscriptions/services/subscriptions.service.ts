import { Injectable } from '@nestjs/common'
import type { PremiumPlan } from '@prisma/client'
import { toEtb } from '../../../common/money/etb'
import { addMonths } from '../../../common/time/day'
import type { Db } from '../../../core/database/db'
import { lock } from '../../../core/database/locks'
import { HISTORY_SIZE, PLANS } from '../constants/plans'
import { SettingsService } from '../../settings/services/settings.service'
import { SubscriptionsErrors } from '../constants/subscriptions.errors'
import { PremiumPeriodRepository } from '../repositories/premium-period.repository'

/** Bought with a plan, or given by a super admin for some months. */
export type PremiumLength = { plan: PremiumPlan } | { months: number }

/** Who has Premium and until when. Time changes only through `addPeriod` and `end`, one change per user at a time. */
@Injectable()
export class SubscriptionsService {
  constructor(
    private readonly periods: PremiumPeriodRepository,
    private readonly settings: SettingsService,
  ) {}

  /** One plan's length and today's price, for starting a payment. */
  async plan(plan: PremiumPlan) {
    const settings = await this.settings.current()
    return { months: PLANS[plan].months, priceSantim: settings[PLANS[plan].price] }
  }

  async plans() {
    const settings = await this.settings.current()
    return { items: Object.entries(PLANS).map(([id, plan]) => ({ id, months: plan.months, priceEtb: toEtb(settings[plan.price]) })) }
  }

  /** Earning (invites, YouTube, ads) is for Premium users: anyone else is asked to upgrade. */
  async requirePremium(userId: string) {
    if (!(await this.status(userId)).premium) throw SubscriptionsErrors.premiumRequired()
  }

  /** Periods follow each other with no gaps inside a run, so the latest end tells whether Premium is on now. */
  async status(userId: string) {
    const periods = await this.periods.history(userId, HISTORY_SIZE)
    const until = periods[0]?.endsAt
    const premium = Boolean(until && until > new Date())
    return { premium, premiumUntil: premium ? until : null, periods }
  }

  /**
   * Adds time after the user's current Premium (or from now). Runs inside the caller's transaction: the lock keeps
   * two changes from starting at the same moment, and `source` makes a repeat return the first result.
   */
  async addPeriod(tx: Db, userId: string, length: PremiumLength, source: string) {
    await lock(tx, `premium:${userId}`)
    const existing = await this.periods.findBySource(tx, source)
    if (existing) return existing
    const now = new Date()
    const lastEnd = await this.periods.lastEnd(tx, userId)
    const startsAt = lastEnd && lastEnd > now ? lastEnd : now
    const [plan, months] = 'plan' in length ? [length.plan, PLANS[length.plan].months] : [null, length.months]
    return this.periods.create(tx, { userId, plan, startsAt, endsAt: addMonths(startsAt, months), source })
  }

  /** Ends Premium now, including time waiting to start. False if the user had none. */
  async end(tx: Db, userId: string) {
    await lock(tx, `premium:${userId}`)
    return (await this.periods.endAt(tx, userId, new Date())) > 0
  }
}
