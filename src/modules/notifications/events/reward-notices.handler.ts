import { Injectable, type OnModuleInit } from '@nestjs/common'
import { toEtb } from '../../../common/money/etb'
import { PrismaService } from '../../../core/database/prisma.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { InviteRewarded } from '../../rewards/events/invite-rewarded.event'
import { NotificationsService } from '../services/notifications.service'

/** Rewards earned become notifications. */
@Injectable()
export class RewardNoticesHandler implements OnModuleInit {
  constructor(
    private readonly events: EventBus,
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    this.events.subscribe(InviteRewarded, 'notifications.reward-notice', ({ userId, amountSantim }) =>
      this.prisma.$transaction(async (tx) => {
        const body = `Someone you invited got Premium. ETB ${toEtb(amountSantim)} was added to your wallet.`
        await this.notifications.notify(tx, userId, { type: 'reward', title: 'You earned a reward', body })
      }),
    )
  }
}
