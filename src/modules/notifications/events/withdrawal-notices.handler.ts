import { Injectable, type OnModuleInit } from '@nestjs/common'
import { toEtb } from '../../../common/money/etb'
import { PrismaService } from '../../../core/database/prisma.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { WithdrawalSettled } from '../../wallet/events/withdrawal-settled.event'
import { NotificationsService } from '../services/notifications.service'

/** Settled withdrawals become notifications. */
@Injectable()
export class WithdrawalNoticesHandler implements OnModuleInit {
  constructor(
    private readonly events: EventBus,
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    this.events.subscribe(WithdrawalSettled, 'notifications.withdrawal-notice', ({ userId, amountSantim, paid }) => {
      const amount = `ETB ${toEtb(amountSantim)}`
      const message = paid
        ? { title: 'Withdrawal sent', body: `${amount} was sent to your account.` }
        : { title: 'Withdrawal failed', body: `Your withdrawal of ${amount} didn’t go through. The money is back in your wallet.` }
      return this.prisma.$transaction(async (tx) => {
        await this.notifications.notify(tx, userId, { type: 'withdrawal', ...message })
      })
    })
  }
}
