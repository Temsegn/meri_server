import { createHash } from 'node:crypto'
import { Injectable, Logger } from '@nestjs/common'
import { Prisma, type YoutubeCheck, type YoutubeCheckStatus } from '@prisma/client'
import { AuditService } from '../../../core/audit/audit.service'
import { lock } from '../../../core/database/locks'
import { PrismaService } from '../../../core/database/prisma.service'
import { type GoogleClient, GoogleRefused } from '../../../core/google/google'
import { GoogleService } from '../../../core/google/google.service'
import { digest, randomToken, sha256 } from '../../../core/security/secrets'
import { SettingsService } from '../../settings/services/settings.service'
import { SubscriptionsService } from '../../subscriptions/services/subscriptions.service'
import { WalletService } from '../../wallet/services/wallet.service'
import { CHANNEL_DETAILS_DAYS, YOUTUBE_STATE_MINUTES } from '../constants/rewards.constants'
import { RewardsErrors } from '../constants/rewards.errors'
import type { StartYoutubeDto } from '../dto/rewards.dto'
import { YoutubeChannelRepository } from '../repositories/youtube-channel.repository'
import { YoutubeCheckRepository } from '../repositories/youtube-check.repository'

/** What the app shows for a channel. */
type CheckStatus = Exclude<YoutubeCheckStatus, 'email_mismatch'>
export type YoutubeStatus = 'not_connected' | 'connecting' | CheckStatus
/** The page Google sends the user back to. */
export type CallbackPage = { ok: boolean; title: string; message: string }

/** A check waiting for Google counts only until it expires. */
const statusOf = (check?: YoutubeCheck): YoutubeStatus => {
  // Older servers asked for an email that had to match; those checks start again.
  if (!check || check.status === 'email_mismatch') return 'not_connected'
  if (check.status !== 'pending') return check.status
  return check.stateExpiresAt && check.stateExpiresAt > new Date() ? 'connecting' : 'not_connected'
}

/** PKCE: the verifier is derived from the state with APP_SECRET, so nothing secret needs storing between the two steps. */
const verifierFor = (state: string) => digest('youtube-pkce', state)
const challengeFor = (verifier: string) => createHash('sha256').update(verifier).digest('base64url')

const PAGES: Record<'expired' | 'cancelled' | 'off' | CheckStatus, CallbackPage> = {
  expired: { ok: false, title: 'This link has expired', message: 'Go back to Meri and tap Check again.' },
  cancelled: { ok: false, title: 'Sign-in cancelled', message: 'Nothing was checked. Go back to Meri to try again.' },
  off: { ok: false, title: 'Not available right now', message: 'Earning with YouTube is turned off for now. Nothing was checked. Go back to Meri.' },
  pending: { ok: false, title: 'Still checking', message: 'Go back to Meri.' },
  subscribed: { ok: true, title: 'You follow the channel', message: 'Your reward is in your Meri wallet. Go back to Meri.' },
  not_subscribed: { ok: false, title: 'Not subscribed yet', message: 'Subscribe to the channel on YouTube, then go back to Meri and check again.' },
  account_used: { ok: false, title: 'Already rewarded', message: 'This Google account already earned the reward on another Meri account.' },
  failed: { ok: false, title: 'We couldn’t check', message: 'Google didn’t answer. Go back to Meri and try again in a minute.' },
}

/**
 * Earning by following YouTube channels, once for each. The user signs in on Google's page with any account they like; this server
 * alone talks to Google, checks that YouTube lists the subscription, then pays once.
 * Google tokens live only for the check and are revoked after it; the app never sees them.
 */
@Injectable()
export class YoutubeService {
  private readonly logger = new Logger(YoutubeService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly channels: YoutubeChannelRepository,
    private readonly checks: YoutubeCheckRepository,
    private readonly google: GoogleService,
    private readonly settings: SettingsService,
    private readonly subscriptions: SubscriptionsService,
    private readonly wallet: WalletService,
    private readonly audit: AuditService,
  ) {}

  /** The channels on now, each with where this user stands on it. */
  async status(userId: string) {
    const [settings, channels, checks] = await Promise.all([this.settings.current(), this.channels.active(), this.checks.ofUser(userId)])
    return {
      available: Boolean(settings.youtubeEnabled && channels.length && this.google.configured),
      rewardSantim: settings.youtubeRewardSantim,
      earnedSantim: checks.reduce((sum, check) => sum + (check.rewardSantim ?? 0), 0),
      channels: channels.map(({ id, name, handle, imageUrl }) => {
        const check = checks.find((one) => one.channelId === id)
        return {
          id,
          name,
          handle,
          imageUrl,
          url: `https://www.youtube.com/channel/${id}`,
          status: statusOf(check),
          email: check?.email ?? null,
          rewardedAt: check?.rewardedAt ?? null,
          earnedSantim: check?.rewardSantim ?? 0,
        }
      }),
    }
  }

  /** Premium only. Returns Google's sign-in page for the app to open in the browser. */
  async start(userId: string, { channelId }: StartYoutubeDto) {
    if (!(await this.settings.current()).youtubeEnabled) throw RewardsErrors.youtubeUnavailable()
    await this.subscriptions.requirePremium(userId)
    const client = this.google.client
    if (!client) throw RewardsErrors.youtubeUnavailable()
    if (!(await this.channels.find(channelId))?.active) throw RewardsErrors.unknownChannel()
    // Once per user and channel, whatever Google account they use now.
    if ((await this.checks.find(userId, channelId))?.rewardedAt) throw RewardsErrors.youtubeRewarded()
    const state = randomToken()
    await this.checks.start(userId, channelId, { stateHash: sha256(state), stateExpiresAt: new Date(Date.now() + YOUTUBE_STATE_MINUTES * 60_000) })
    return { authUrl: client.authUrl({ state, codeChallenge: challengeFor(verifierFor(state)) }) }
  }

  /** Google sends the browser back here. Never throws: whatever happens, the user gets a page and the check a status. */
  async callback(query: { state?: string; code?: string; error?: string }): Promise<CallbackPage> {
    const check = query.state ? await this.checks.takeState(sha256(query.state)) : null
    if (!check || !query.state) return PAGES.expired
    if (!(await this.settings.current()).youtubeEnabled) {
      await this.checks.finish(check.userId, check.channelId, 'failed')
      return PAGES.off
    }
    const client = this.google.client
    if (!client) return this.end(check, 'failed')
    if (query.error || !query.code) {
      await this.checks.finish(check.userId, check.channelId, 'failed')
      return PAGES.cancelled
    }
    let token: string | undefined
    try {
      token = await client.exchange(query.code, verifierFor(query.state))
      const account = await client.account(token)
      await this.checks.signedIn(check.userId, check.channelId, account.email)
      await this.describe(client, token, check.channelId)
      if (!(await client.follows(token, check.channelId))) return await this.end(check, 'not_subscribed')
      return await this.reward(check, account.id)
    } catch (error) {
      this.logger.warn(`YouTube check for ${check.userId} failed${error instanceof GoogleRefused ? ' (refused)' : ''}: ${(error as Error).message}`)
      return this.end(check, 'failed')
    } finally {
      if (token) await client.revoke(token)
    }
  }

  /** Keeps the channel's handle and picture fresh, with the access just given. The check goes on without them. */
  private async describe(client: GoogleClient, token: string, channelId: string) {
    const asked = (await this.channels.find(channelId))?.detailsAt
    if (asked && asked.getTime() > Date.now() - CHANNEL_DETAILS_DAYS * 86_400_000) return
    try {
      await this.channels.describe(channelId, await client.channel(token, channelId))
    } catch (error) {
      this.logger.warn(`No details for YouTube channel ${channelId}: ${(error as Error).message}`)
    }
  }

  private async end(check: YoutubeCheck, status: CheckStatus) {
    await this.checks.finish(check.userId, check.channelId, status)
    return PAGES[status]
  }

  /** Pays once per user and channel, and once per Google account and channel, in one transaction with its audit entry. */
  private async reward({ userId, channelId }: YoutubeCheck, googleId: string) {
    const { youtubeRewardSantim: amountSantim } = await this.settings.current()
    try {
      await this.prisma.$transaction(async (tx) => {
        await lock(tx, `youtube:${userId}:${channelId}`)
        if ((await this.checks.find(userId, channelId, tx))?.rewardedAt) return void (await this.checks.finish(userId, channelId, 'subscribed', tx))
        await this.checks.rewarded(tx, userId, channelId, { googleId, rewardSantim: amountSantim })
        await this.wallet.credit(tx, userId, amountSantim, 'youtube_reward', `youtube:${channelId}:${userId}`)
        await this.audit.record({ actorId: userId, action: 'rewards.youtube', targetId: userId, detail: { channelId, googleId, amountSantim } }, tx)
      })
      return PAGES.subscribed
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        await this.checks.finish(userId, channelId, 'account_used')
        return PAGES.account_used
      }
      throw error
    }
  }
}
