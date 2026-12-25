import { Injectable, type OnModuleInit } from '@nestjs/common'
import { EventBus } from '../../../core/queue/event-bus.service'
import { PremiumPurchased } from '../../payments/events/premium-purchased.event'
import { InvitationsService } from '../services/invitations.service'

/** A Premium purchase may earn the buyer's inviter their reward. */
@Injectable()
export class InviteRewardHandler implements OnModuleInit {
  constructor(
    private readonly events: EventBus,
    private readonly invitations: InvitationsService,
  ) {}

  onModuleInit() {
    this.events.subscribe(PremiumPurchased, 'rewards.invite-reward', ({ userId }) => this.invitations.rewardInviter(userId))
  }
}
