import { Module } from '@nestjs/common'
import { SubscriptionsModule } from '../subscriptions/subscriptions.module'
import { UsersModule } from '../users/users.module'
import { WalletModule } from '../wallet/wallet.module'
import { OverviewController } from './controllers/overview.controller'
import { PeopleController } from './controllers/people.controller'
import { AuditRepository } from './repositories/audit.repository'
import { OverviewRepository } from './repositories/overview.repository'
import { PeopleRepository } from './repositories/people.repository'
import { ActivityService } from './services/activity.service'
import { OverviewService } from './services/overview.service'
import { PeopleService } from './services/people.service'
import { TeamService } from './services/team.service'

/** Reads for the admin site that cross modules. Changes stay with the module that owns the data. */
@Module({
  imports: [UsersModule, SubscriptionsModule, WalletModule],
  controllers: [OverviewController, PeopleController],
  providers: [OverviewRepository, AuditRepository, PeopleRepository, OverviewService, ActivityService, PeopleService, TeamService],
})
export class AdminModule {}
