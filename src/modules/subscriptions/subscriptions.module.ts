import { Module } from '@nestjs/common'
import { SubscriptionsController } from './controllers/subscriptions.controller'
import { PremiumPeriodRepository } from './repositories/premium-period.repository'
import { SubscriptionsService } from './services/subscriptions.service'

@Module({
  controllers: [SubscriptionsController],
  providers: [PremiumPeriodRepository, SubscriptionsService],
  exports: [SubscriptionsService],
})
export class SubscriptionsModule {}
