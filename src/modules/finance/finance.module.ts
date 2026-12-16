import { Module } from '@nestjs/common'
import { AdminSubscriptionsController, SubscriptionsController } from './subscriptions/subscriptions.controller'
import { SubscriptionsService } from './subscriptions/subscriptions.service'

/** Meri's own money: Premium subscriptions (later also the wallet and payouts). Not the user's budgeting data. */
@Module({
  controllers: [SubscriptionsController, AdminSubscriptionsController],
  providers: [SubscriptionsService],
  exports: [SubscriptionsService],
})
export class FinanceModule {}
