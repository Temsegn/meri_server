import { Injectable, type OnModuleInit } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { PremiumEnded } from '../../subscriptions/events/premium-ended.event'
import { PremiumEnding } from '../../subscriptions/events/premium-ending.event'
import { NotificationsService } from '../services/notifications.service'

/** Subscriptions' Premium reminders become notifications. */
@Injectable()
export class PremiumNoticesHandler implements OnModuleInit {
  constructor(
    private readonly events: EventBus,
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    this.events.subscribe(PremiumEnding, 'notifications.premium-notice', ({ userId, daysLeft }) =>
      this.notify(userId, 'Premium ends soon', `Your Premium ends in ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}. Renew to keep everything unlocked.`),
    )
    this.events.subscribe(PremiumEnded, 'notifications.premium-notice', ({ userId }) =>
      this.notify(userId, 'Premium ended', 'Your Premium has ended. Renew any time to unlock everything again.'),
    )
  }

  private async notify(userId: string, title: string, body: string) {
    await this.prisma.$transaction((tx) => this.notifications.notify(tx, userId, { type: 'payment', title, body }))
  }
}
