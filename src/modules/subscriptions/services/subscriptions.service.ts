import { Injectable } from '@nestjs/common'
import { toEtb } from '../../../common/money/etb'
import { addMonths } from '../../../common/time/day'
import type { Db } from '../../../core/database/db'
import { lock } from '../../../core/database/locks'
import { HISTORY_SIZE } from '../constants/plans'
import { SubscriptionsErrors } from '../constants/subscriptions.errors'
import { PlanRepository } from '../repositories/plan.repository'
import { PremiumPeriodRepository } from '../repositories/premium-period.repository'

/** Bought with a plan (its length when it was bought, if known), or given by a super admin for some months. */
export type PremiumLength = { plan: string; months?: number | null } | { plan?: undefined; months: number }

/** Who has Premium and until when. Time changes only through `addPeriod` and `end`, one change per user at a time. */
@Injectable()
export class SubscriptionsService {
  constructor(
    private readonly periods: PremiumPeriodRepository,
    private readonly plansOnSale: PlanRepository,
  ) {}

  /** One plan's length and today's price, for starting a payment. */
  async plan(id: string) {
    const plan = await this.plansOnSale.find(id)
    if (!plan) throw SubscriptionsErrors.planNotFound()
    return plan
  }

  async plans() {
    const plans = await this.plansOnSale.list()
    return { items: plans.map(({ priceSantim, ...plan }) => ({ ...plan, priceEtb: toEtb(priceSantim) })) }
  }

  /** The name of every plan by its id, deleted ones too. */
  planNames() {
    return this.plansOnSale.names()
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
    const months = length.months ?? (await this.plansOnSale.months(tx, length.plan as string))
    return this.periods.create(tx, { userId, plan: length.plan ?? null, startsAt, endsAt: addMonths(startsAt, months), source })
  }

  /** Ends Premium now, including time waiting to start. False if the user had none. */
  async end(tx: Db, userId: string) {
    await lock(tx, `premium:${userId}`)
    return (await this.periods.endAt(tx, userId, new Date())) > 0
  }
}
