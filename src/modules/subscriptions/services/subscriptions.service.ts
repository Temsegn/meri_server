import { Injectable } from '@nestjs/common'
import type { PremiumPlan } from '@prisma/client'
import { toEtb } from '../../../common/money/etb'
import { addMonths } from '../../../common/time/day'
import type { Db } from '../../../core/database/db'
import { lock } from '../../../core/database/locks'
import { HISTORY_SIZE, PLANS } from '../constants/plans'
import { PremiumPeriodRepository } from '../repositories/premium-period.repository'

/** Who has Premium and until when. Time is only ever added through `addPeriod`. */
@Injectable()
export class SubscriptionsService {
  constructor(private readonly periods: PremiumPeriodRepository) {}

  /** One plan's length and price, for starting a payment. */
  plan(plan: PremiumPlan) {
    return PLANS[plan]
  }

  plans() {
    return { items: Object.entries(PLANS).map(([id, plan]) => ({ id, months: plan.months, priceEtb: toEtb(plan.priceSantim) })) }
  }

  /** Periods follow each other with no gaps inside a run, so the latest end tells whether Premium is on now. */
  async status(userId: string) {
    const periods = await this.periods.history(userId, HISTORY_SIZE)
    const until = periods[0]?.endsAt
    const premium = Boolean(until && until > new Date())
    return { premium, premiumUntil: premium ? until : null, periods }
  }

  /**
   * Adds one plan's time after the user's current Premium (or from now). Must run inside the caller's transaction:
   * the lock keeps two payments from starting at the same moment, and `source` makes a repeat return the first result.
   */
  async addPeriod(tx: Db, userId: string, plan: PremiumPlan, source: string) {
    await lock(tx, `premium:${userId}`)
    const existing = await this.periods.findBySource(tx, source)
    if (existing) return existing
    const now = new Date()
    const lastEnd = await this.periods.lastEnd(tx, userId)
    const startsAt = lastEnd && lastEnd > now ? lastEnd : now
    return this.periods.create(tx, { userId, plan, startsAt, endsAt: addMonths(startsAt, PLANS[plan].months), source })
  }
}
