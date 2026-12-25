import { Injectable } from '@nestjs/common'
import { randomInt } from 'node:crypto'
import { PrismaService } from '../../../core/database/prisma.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { SubscriptionsService } from '../../subscriptions/services/subscriptions.service'
import { UsersService } from '../../users/services/users.service'
import { WalletService } from '../../wallet/services/wallet.service'
import { CLAIM_DAYS, CODE_ALPHABET, CODE_LENGTH, INVITE_REWARD_SANTIM } from '../constants/rewards.constants'
import { RewardsErrors } from '../constants/rewards.errors'
import { InviteRewarded } from '../events/invite-rewarded.event'
import { InvitationRepository } from '../repositories/invitation.repository'
import { InviteCodeRepository } from '../repositories/invite-code.repository'

const newCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')

/**
 * Inviting friends: each user shares a code, a new user enters it soon after joining, and when that new user first
 * buys Premium the inviter earns ETB 50 in their wallet, once per person invited.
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
  ) {}

  /** The user's code, made on first ask, and how their invitations went. */
  async invite(userId: string) {
    const [code, counts] = await Promise.all([this.codeOf(userId), this.invitations.counts(userId)])
    return { code, rewardSantim: INVITE_REWARD_SANTIM, ...counts }
  }

  /** Who invited this user. Only once, soon after joining and before buying Premium, so the reward follows a real invite. */
  async claim(userId: string, code: string) {
    const inviter = await this.codes.owner(code)
    if (!inviter) throw RewardsErrors.unknownCode()
    if (inviter.userId === userId) throw RewardsErrors.ownCode()
    const user = await this.users.find({ id: userId })
    const joinedLongAgo = !user || user.createdAt.getTime() < Date.now() - CLAIM_DAYS * 86_400_000
    if (joinedLongAgo || (await this.subscriptions.status(userId)).periods.some((period) => period.plan)) throw RewardsErrors.tooLate()
    if (!(await this.invitations.create(userId, inviter.userId))) throw RewardsErrors.alreadyInvited()
  }

  /** Called for every confirmed Premium payment; only an invited user's first one pays the inviter. */
  async rewardInviter(invitedId: string) {
    await this.prisma.$transaction(async (tx) => {
      const inviterId = await this.invitations.markRewarded(tx, invitedId)
      if (!inviterId) return
      await this.wallet.credit(tx, inviterId, INVITE_REWARD_SANTIM, 'invite_reward', `invite:${invitedId}`)
      await this.events.publish(tx, InviteRewarded, { userId: inviterId, amountSantim: INVITE_REWARD_SANTIM })
    })
  }

  /** A fresh code on a collision, which is rare: 31^7 codes. */
  private async codeOf(userId: string): Promise<string> {
    for (;;) {
      const existing = await this.codes.ofUser(userId)
      if (existing) return existing.code
      await this.codes.create(userId, newCode())
    }
  }
}
