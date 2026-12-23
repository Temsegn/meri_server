import { Injectable, type OnModuleInit } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { NOTICES } from '../constants/plans'
import { PremiumEnded } from '../events/premium-ended.event'
import { PremiumEnding } from '../events/premium-ending.event'
import { PremiumPeriodRepository } from '../repositories/premium-period.repository'

const DAY_MS = 86_400_000

/**
 * Tells users before their Premium ends and when it has ended, once per run of Premium. Renewing makes a new run, so
 * its end is announced again. Each notice is marked and published in one transaction, so none is lost or doubled.
 */
@Injectable()
export class PremiumNoticesJob implements OnModuleInit {
  constructor(
    private readonly jobs: JobQueue,
    private readonly prisma: PrismaService,
    private readonly events: EventBus,
    private readonly periods: PremiumPeriodRepository,
  ) {}

  onModuleInit() {
    this.jobs.every('subscriptions.premium-notices', NOTICES.everyMs, () => this.run())
  }

  async run() {
    const now = new Date()
    for (const run of await this.periods.runsEnding(now, new Date(now.getTime() + NOTICES.daysBefore * DAY_MS), NOTICES.batch)) {
      const daysLeft = Math.max(1, Math.ceil((run.endsAt.getTime() - now.getTime()) / DAY_MS))
      await this.prisma.$transaction(async (tx) => {
        if (await this.periods.markEnding(tx, run)) await this.events.publish(tx, PremiumEnding, { userId: run.userId, daysLeft })
      })
    }
    for (const run of await this.periods.runsEnded(new Date(now.getTime() - NOTICES.endedWithinDays * DAY_MS), now, NOTICES.batch)) {
      await this.prisma.$transaction(async (tx) => {
        if (await this.periods.markEnded(tx, run)) await this.events.publish(tx, PremiumEnded, { userId: run.userId })
      })
    }
  }
}
