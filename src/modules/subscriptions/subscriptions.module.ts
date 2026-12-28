import { Module } from '@nestjs/common'
import { SettingsModule } from '../settings/settings.module'
import { UsersModule } from '../users/users.module'
import { AdminPremiumController } from './controllers/admin-premium.controller'
import { SubscriptionsController } from './controllers/subscriptions.controller'
import { PremiumNoticesJob } from './jobs/premium-notices.job'
import { PremiumPeriodRepository } from './repositories/premium-period.repository'
import { AdminPremiumService } from './services/admin-premium.service'
import { SubscriptionsService } from './services/subscriptions.service'

@Module({
  imports: [UsersModule, SettingsModule],
  controllers: [SubscriptionsController, AdminPremiumController],
  providers: [PremiumPeriodRepository, SubscriptionsService, AdminPremiumService, PremiumNoticesJob],
  exports: [SubscriptionsService],
})
export class SubscriptionsModule {}
