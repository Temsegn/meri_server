import { Injectable, type OnModuleInit } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { AccountDeleted } from '../../users/events/account-deleted.event'
import { SessionService } from '../services/session.service'

/** A deleted account: auth ends every session it owns. (Requests are already refused: the account isn't found.) */
@Injectable()
export class AccountDeletedHandler implements OnModuleInit {
  constructor(
    private readonly events: EventBus,
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
  ) {}

  onModuleInit() {
    this.events.subscribe(AccountDeleted, 'auth.end-sessions', ({ userId }) => this.sessions.signOutOthers(this.prisma, userId))
  }
}
