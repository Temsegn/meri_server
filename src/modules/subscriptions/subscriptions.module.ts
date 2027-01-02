import { Module } from '@nestjs/common'
import { UsersModule } from '../users/users.module'
import { AdminPlansController } from './controllers/admin-plans.controller'
import { AdminPremiumController } from './controllers/admin-premium.controller'
import { SubscriptionsController } from './controllers/subscriptions.controller'
import { PremiumNoticesJob } from './jobs/premium-notices.job'
import { PlanRepository } from './repositories/plan.repository'
import { PremiumPeriodRepository } from './repositories/premium-period.repository'
import { AdminPlansService } from './services/admin-plans.service'
import { AdminPremiumService } from './services/admin-premium.service'
import { SubscriptionsService } from './services/subscriptions.service'

@Module({
  imports: [UsersModule],
  controllers: [SubscriptionsController, AdminPremiumController, AdminPlansController],
  providers: [PlanRepository, PremiumPeriodRepository, SubscriptionsService, AdminPremiumService, AdminPlansService, PremiumNoticesJob],
  exports: [SubscriptionsService],
})
export class SubscriptionsModule {}
