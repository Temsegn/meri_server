import { Injectable } from '@nestjs/common'
import { PushService } from '../../../core/push/push.service'
import type { ListAuditQuery } from '../dto/overview.dto'
import { OverviewRepository } from '../repositories/overview.repository'

const DAYS = 30
const PAGE_SIZE = 50
const DAY_MS = 86_400_000
/** Addis Ababa is always 3 hours ahead of UTC. */
const addisDay = (at: number) => new Date(at + 3 * 3_600_000).toISOString().slice(0, 10)

/** The admin site's first page, and what admins did. */
@Injectable()
export class OverviewService {
  constructor(
    private readonly overview: OverviewRepository,
    private readonly push: PushService,
  ) {}

  async summary() {
    const days = Array.from({ length: DAYS }, (_, i) => addisDay(Date.now() - (DAYS - 1 - i) * DAY_MS))
    const since = new Date(`${days[0]}T00:00:00+03:00`)
    const [audience, suspended, premium, signUps, devices, withdrawalsToReview] = await Promise.all([
      this.overview.audience(),
      this.overview.suspended(),
      this.overview.premium(),
      this.overview.signUps(since),
      this.overview.devices(),
      this.overview.withdrawalsToReview(),
    ])
    const counts = new Map(signUps.map((row) => [row.day, row.count]))
    return {
      users: audience.all + suspended,
      suspended,
      premium,
      /** Who a message to everyone, or to one language, reaches. */
      audience,
      signUps: days.map((day) => ({ day, count: counts.get(day) ?? 0 })),
      withdrawalsToReview,
      /** `live`: messages also reach phones as push. Otherwise they only appear inside the app. */
      push: { live: !this.push.printsOnly, devices },
    }
  }

  async audit({ cursor, action }: ListAuditQuery) {
    const rows = await this.overview.audit({ action, after: cursor }, PAGE_SIZE + 1)
    const items = rows.slice(0, PAGE_SIZE)
    return { items, nextCursor: rows.length > PAGE_SIZE ? items[items.length - 1].id : null }
  }
}
