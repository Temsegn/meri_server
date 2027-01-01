import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { SubscriptionsService } from '../../subscriptions/services/subscriptions.service'
import { UsersService } from '../../users/services/users.service'
import { WalletService } from '../../wallet/services/wallet.service'
import { SettingsService } from '../../settings/services/settings.service'
import { CLAIM_DAYS, newInviteCode } from '../constants/rewards.constants'
import { RewardsErrors } from '../constants/rewards.errors'
import { InviteRewarded } from '../events/invite-rewarded.event'
import { InvitationRepository } from '../repositories/invitation.repository'
import { InviteCodeRepository } from '../repositories/invite-code.repository'


/**
 * Inviting friends: each user shares a code, a new user enters it soon after joining, and when that new user first
 * buys Premium the inviter earns the invite reward (ETB 50 unless a super admin changed it), once per person invited.
 * Only Premium users get a code to share. Turned off, no code is shown or accepted, but friends already invited still pay.
 */
@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventBus,
    private readonly codes: InviteCodeRepository,
    private readonly invitations: InvitationRepository,
    private readonly users: UsersService,
    private readonly subscriptions: SubscriptionsService,
    private readonly wallet: WalletService,
    private readonly settings: SettingsService,
  ) {}

  /** The user's code, made on first ask, and how their invitations went. Premium only. */
  async invite(userId: string) {
    await this.requireOn()
    await this.subscriptions.requirePremium(userId)
    const [code, counts, settings] = await Promise.all([this.codeOf(userId), this.invitations.counts(userId), this.settings.current()])
    return { code, rewardSantim: settings.inviteRewardSantim, ...counts }
  }

  /** Who invited this user. Only once, soon after joining and before buying Premium, so the reward follows a real invite. */
  async claim(userId: string, code: string) {
    await this.requireOn()
    const inviter = await this.codes.owner(code)
    if (!inviter) throw RewardsErrors.unknownCode()
    if (inviter.userId === userId) throw RewardsErrors.ownCode()
    const user = await this.users.find({ id: userId })
    const joinedLongAgo = !user || user.createdAt.getTime() < Date.now() - CLAIM_DAYS * 86_400_000
    if (joinedLongAgo || (await this.subscriptions.status(userId)).periods.some((period) => period.plan)) throw RewardsErrors.tooLate()
    if (!(await this.invitations.create(userId, inviter.userId))) throw RewardsErrors.alreadyInvited()
  }

  private async requireOn() {
    if (!(await this.settings.current()).invitesEnabled) throw RewardsErrors.invitesOff()
  }

  /**
   * Called for every confirmed Premium payment; only an invited user's first one pays the inviter. Also when inviting
   * is off: that reward was promised when the friend entered the code.
   */
  async rewardInviter(invitedId: string) {
    const { inviteRewardSantim: amountSantim } = await this.settings.current()
    await this.prisma.$transaction(async (tx) => {
      const inviterId = await this.invitations.markRewarded(tx, invitedId, amountSantim)
      if (!inviterId) return
      await this.wallet.credit(tx, inviterId, amountSantim, 'invite_reward', `invite:${invitedId}`)
      await this.events.publish(tx, InviteRewarded, { userId: inviterId, amountSantim })
    })
  }

  /** A fresh code on a collision: the code is unique in the database, so a taken one is skipped and another drawn. */
  private async codeOf(userId: string): Promise<string> {
    for (;;) {
      const existing = await this.codes.ofUser(userId)
      if (existing) return existing.code
      await this.codes.create(userId, newInviteCode())
    }
  }
}
