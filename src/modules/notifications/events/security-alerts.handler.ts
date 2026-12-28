import { Injectable, type OnModuleInit } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { PinChanged } from '../../auth/events/pin-changed.event'
import { SignedIn } from '../../auth/events/signed-in.event'
import { NotificationsService } from '../services/notifications.service'

/** Auth's sign-ins and PIN changes become security alerts, so a user hears at once if someone else got in. */
@Injectable()
export class SecurityAlertsHandler implements OnModuleInit {
  constructor(
    private readonly events: EventBus,
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    this.events.subscribe(SignedIn, 'notifications.security-alert', ({ userId, sessionId, device }) =>
      this.alert(userId, 'New sign-in', `Your account was signed in on ${device}. If this wasn't you, change your PIN.`, sessionId),
    )
    this.events.subscribe(PinChanged, 'notifications.security-alert', ({ userId, how }) =>
      this.alert(
        userId,
        how === 'reset' ? 'PIN reset' : 'PIN changed',
        `Your PIN was ${how === 'reset' ? 'reset with an email code' : 'changed'}. If this wasn't you, contact support.`,
      ),
    )
  }

  /** The device that just signed in already knows: it's told nothing. */
  private async alert(userId: string, title: string, body: string, exceptSessionId?: string) {
    await this.prisma.$transaction((tx) => this.notifications.notify(tx, userId, { type: 'security', title, body }, { exceptSessionId }))
  }
}
