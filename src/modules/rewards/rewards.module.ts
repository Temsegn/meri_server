import { Module } from '@nestjs/common'
import { SubscriptionsModule } from '../subscriptions/subscriptions.module'
import { UsersModule } from '../users/users.module'
import { WalletModule } from '../wallet/wallet.module'
import { RewardsController } from './controllers/rewards.controller'
import { InviteRewardHandler } from './events/invite-reward.handler'
import { InvitationRepository } from './repositories/invitation.repository'
import { InviteCodeRepository } from './repositories/invite-code.repository'
import { InvitationsService } from './services/invitations.service'

@Module({
  imports: [UsersModule, SubscriptionsModule, WalletModule],
  controllers: [RewardsController],
  providers: [InviteCodeRepository, InvitationRepository, InvitationsService, InviteRewardHandler],
})
export class RewardsModule {}
