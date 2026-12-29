import { Injectable, type OnModuleInit } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { type Credit, WalletCheck } from '../../wallet/services/wallet-check.service'
import { InvitationRepository } from '../repositories/invitation.repository'
import { YoutubeCheckRepository } from '../repositories/youtube-check.repository'

/** Tells the wallet how to confirm the money rewards paid: each entry must match a reward this module recorded. */
@Injectable()
export class RewardCreditChecks implements OnModuleInit {
  constructor(
    private readonly wallet: WalletCheck,
    private readonly invitations: InvitationRepository,
    private readonly youtube: YoutubeCheckRepository,
  ) {}

  onModuleInit() {
    this.wallet.register('invite_reward', (db, userId, credits) => this.invites(db, userId, credits))
    this.wallet.register('youtube_reward', (db, userId, credits) => this.youtubeRewards(db, userId, credits))
  }

  /** `invite:<invited user>`: that user was invited by this one, and the invitation was rewarded with this amount. */
  private async invites(db: Db, userId: string, credits: Credit[]) {
    const ids = credits.map((credit) => credit.source.replace(/^invite:/, ''))
    const paid = new Map((await this.invitations.paid(db, ids.filter(isUuid))).map((invitation) => [invitation.invitedId, invitation]))
    return credits.flatMap((credit, i) => {
      const invitation = paid.get(ids[i])
      return invitation?.inviterId === userId && invitation.rewardSantim === credit.amountSantim ? [] : [`entry ${credit.source}: no matching rewarded invitation`]
    })
  }

  /** `youtube:<channel>:<user>`: this user's check for that channel was rewarded with this amount. */
  private async youtubeRewards(db: Db, userId: string, credits: Credit[]) {
    const paid = new Map((await this.youtube.paid(db, userId)).map((check) => [`youtube:${check.channelId}:${userId}`, check.rewardSantim]))
    return credits.flatMap((credit) => (paid.get(credit.source) === credit.amountSantim ? [] : [`entry ${credit.source}: no matching YouTube reward`]))
  }
}

const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
