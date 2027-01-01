import { Injectable, Logger } from '@nestjs/common'
import { AdmobService } from '../../../core/admob/admob.service'
import { lock } from '../../../core/database/locks'
import { PrismaService } from '../../../core/database/prisma.service'
import { SettingsService } from '../../settings/services/settings.service'
import { SubscriptionsService } from '../../subscriptions/services/subscriptions.service'
import { POINTS_HISTORY_SIZE } from '../constants/rewards.constants'
import { PointEntryRepository } from '../repositories/point-entry.repository'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** The day's limit restarts at midnight in Addis Ababa (UTC+3). */
const startOfToday = () => {
  const addis = new Date(Date.now() + 3 * 3_600_000)
  return new Date(Date.UTC(addis.getUTCFullYear(), addis.getUTCMonth(), addis.getUTCDate()) - 3 * 3_600_000)
}

/**
 * Points for watching rewarded ads. The app only shows the ad: points are added when AdMob itself calls this server
 * with a signed reward, so an ad can't be claimed without being watched, or twice. Premium only, up to a daily limit,
 * and nothing while ads are turned off (points already earned stay).
 */
@Injectable()
export class AdRewardsService {
  private readonly logger = new Logger(AdRewardsService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly points: PointEntryRepository,
    private readonly admob: AdmobService,
    private readonly settings: SettingsService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  async summary(userId: string) {
    const [settings, points, watchedToday, entries] = await Promise.all([
      this.settings.current(),
      this.points.balance(userId),
      this.points.countSince(userId, 'ad_reward', startOfToday()),
      this.points.latest(userId, POINTS_HISTORY_SIZE),
    ])
    return { points, watchedToday, adsPerDay: settings.adsPerDay, pointsPerAd: settings.adPoints, entries }
  }

  /** AdMob's callback. False when it isn't signed by AdMob; true when handled, even if nothing was added. */
  async reward(rawQuery: string) {
    const reward = await this.admob.reward(rawQuery)
    if (!reward) return false
    const { userId, transactionId } = reward
    if (!UUID.test(userId) || !(await this.subscriptions.status(userId)).premium) {
      this.logger.warn(`Ad ${transactionId} skipped: not a Premium user`)
      return true
    }
    const { adPoints, adsPerDay, adsEnabled } = await this.settings.current()
    if (!adsEnabled) {
      this.logger.warn(`Ad ${transactionId} skipped: ads are turned off`)
      return true
    }
    await this.prisma.$transaction(async (tx) => {
      await lock(tx, `ads:${userId}`)
      if ((await this.points.countSince(userId, 'ad_reward', startOfToday(), tx)) >= adsPerDay) return
      await this.points.add(tx, { userId, points: adPoints, kind: 'ad_reward', source: `ad:${transactionId}` })
    })
    return true
  }
}
