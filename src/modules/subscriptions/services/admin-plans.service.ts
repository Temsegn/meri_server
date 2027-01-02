import { Injectable } from '@nestjs/common'
import type { AccessUser } from '../../../core/access/access'
import { AuditService } from '../../../core/audit/audit.service'
import type { Db } from '../../../core/database/db'
import { lock } from '../../../core/database/locks'
import { PrismaService } from '../../../core/database/prisma.service'
import { SubscriptionsErrors } from '../constants/subscriptions.errors'
import type { SavePlanDto } from '../dto/plans.dto'
import { PlanRepository } from '../repositories/plan.repository'
import { PremiumPeriodRepository } from '../repositories/premium-period.repository'

/** Super admins setting what Premium costs. Changes count for new payments only; every change is audited. */
@Injectable()
export class AdminPlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlanRepository,
    private readonly periods: PremiumPeriodRepository,
    private readonly audit: AuditService,
  ) {}

  async list() {
    const [plans, sold] = await Promise.all([this.plans.list(), this.periods.countByPlan()])
    return { items: plans.map((plan) => ({ ...plan, payments: sold.get(plan.id) ?? 0 })) }
  }

  create(admin: AccessUser, data: SavePlanDto) {
    return this.change(async (tx) => {
      await this.assertUnlike(tx, data)
      const plan = await this.plans.create(tx, data)
      await this.audit.record({ actorId: admin.userId, action: 'plans.create', detail: { planId: plan.id, ...data } }, tx)
      return plan
    })
  }

  update(admin: AccessUser, id: string, data: SavePlanDto) {
    return this.change(async (tx) => {
      const before = await this.existing(tx, id)
      await this.assertUnlike(tx, data, id)
      const plan = await this.plans.update(tx, id, data)
      await this.audit.record({ actorId: admin.userId, action: 'plans.update', detail: { planId: id, ...data, fromPriceSantim: before.priceSantim } }, tx)
      return plan
    })
  }

  /** Nobody can buy it any more; who already paid keeps Premium until their end date. */
  delete(admin: AccessUser, id: string) {
    return this.change(async (tx) => {
      await this.existing(tx, id)
      const { name } = await this.plans.delete(tx, id)
      await this.audit.record({ actorId: admin.userId, action: 'plans.delete', detail: { planId: id, name } }, tx)
    })
  }

  /** One change to the plans at a time, so two can't end up with the same name or length. */
  private change<T>(work: (tx: Db) => Promise<T>) {
    return this.prisma.$transaction(async (tx) => {
      await lock(tx, 'plans')
      return work(tx)
    })
  }

  private async existing(tx: Db, id: string) {
    const plan = await this.plans.find(id, tx)
    if (!plan) throw SubscriptionsErrors.planNotFound()
    return plan
  }

  private async assertUnlike(tx: Db, { name, months }: SavePlanDto, id?: string) {
    const others = (await this.plans.list(tx)).filter((plan) => plan.id !== id)
    const sameLength = others.find((plan) => plan.months === months)
    if (sameLength) throw SubscriptionsErrors.sameLength(sameLength.name)
    if (others.some((plan) => plan.name.toLowerCase() === name.toLowerCase())) throw SubscriptionsErrors.sameName()
  }
}
