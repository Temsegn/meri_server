import { Injectable } from '@nestjs/common'
import { PushService } from '../../../core/push/push.service'
import { PlatformLedger } from '../../wallet/services/platform-ledger.service'
import { windowOf } from '../constants/period'
import type { ReportQuery } from '../dto/overview.dto'
import { FACT_NAMES, type Fact, OverviewRepository } from '../repositories/overview.repository'
import { TeamService } from './team.service'

/** The admin site's first page, and the counts its menu and tabs show. */
@Injectable()
export class OverviewService {
  constructor(
    private readonly overview: OverviewRepository,
    private readonly platform: PlatformLedger,
    private readonly team: TeamService,
    private readonly push: PushService,
  ) {}

  async summary() {
    const [audience, suspended, premium, devices, review, money, newFeedback, draftCourses, invited, { balanceSantim, owedToUsersSantim }] = await Promise.all([
      this.overview.audience(),
      this.overview.suspended(),
      this.overview.premium(),
      this.overview.devices(),
      this.overview.withdrawalsToReview(),
      this.overview.moneyCounts(),
      this.overview.newFeedback(),
      this.overview.draftCourses(),
      this.team.invited(),
      this.platform.summary(),
    ])
    return {
      users: audience.all + suspended,
      suspended,
      premium,
      /** Who a message to everyone, or to one language, reaches. */
      audience,
      balanceSantim,
      owedToUsersSantim,
      withdrawalsToReview: review.count,
      reviewSantim: review.santim,
      money,
      newFeedback,
      draftCourses,
      invited,
      /** `live`: messages also reach phones as push. Otherwise they only appear inside the app. */
      push: { live: !this.push.printsOnly, devices },
    }
  }

  /** Each fact in a period: totals, the change from the time before, and the chart's points. */
  async report({ period }: ReportQuery) {
    const now = Date.now()
    const oldest = (await this.overview.oldest()) ?? now
    const window = windowOf(period, now, oldest)
    const facts = await Promise.all(
      FACT_NAMES.map(async (fact) => {
        const [totals, points] = await Promise.all([this.overview.totals(fact, window), this.overview.points(fact, window)])
        return [fact, { ...totals, points }] as const
      }),
    )
    return {
      period,
      now: new Date(now),
      start: new Date(window.start),
      firstPoint: new Date(window.first),
      stepMs: window.step,
      facts: Object.fromEntries(facts) as Record<Fact, (typeof facts)[number][1]>,
    }
  }
}
