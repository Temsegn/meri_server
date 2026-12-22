import { Injectable, type OnModuleInit } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { AccountDeleted } from '../../users/events/account-deleted.event'
import { AccountSuspended } from '../../users/events/account-suspended.event'
import { SessionService } from '../services/session.service'

/**
 * A deleted, removed or suspended account: auth ends every session it owns. Requests are already refused before this
 * runs, because the users module no longer finds the account.
 */
@Injectable()
export class EndSessionsHandler implements OnModuleInit {
  constructor(
    private readonly events: EventBus,
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
  ) {}

  onModuleInit() {
    const endAll = ({ userId }: { userId: string }) => this.sessions.signOutOthers(this.prisma, userId)
    this.events.subscribe(AccountDeleted, 'auth.end-sessions', endAll)
    this.events.subscribe(AccountSuspended, 'auth.end-sessions', endAll)
  }
}
