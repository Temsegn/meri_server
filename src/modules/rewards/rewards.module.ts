import { Module } from '@nestjs/common'
import { SettingsModule } from '../settings/settings.module'
import { SubscriptionsModule } from '../subscriptions/subscriptions.module'
import { UsersModule } from '../users/users.module'
import { WalletModule } from '../wallet/wallet.module'
import { AdsController } from './controllers/ads.controller'
import { RewardsController } from './controllers/rewards.controller'
import { YoutubeController } from './controllers/youtube.controller'
import { InviteRewardHandler } from './events/invite-reward.handler'
import { InvitationRepository } from './repositories/invitation.repository'
import { InviteCodeRepository } from './repositories/invite-code.repository'
import { PointEntryRepository } from './repositories/point-entry.repository'
import { YoutubeCheckRepository } from './repositories/youtube-check.repository'
import { AdRewardsService } from './services/ad-rewards.service'
import { InvitationsService } from './services/invitations.service'
import { RewardCreditChecks } from './services/reward-credit-checks'
import { YoutubeService } from './services/youtube.service'

@Module({
  imports: [UsersModule, SubscriptionsModule, WalletModule, SettingsModule],
  controllers: [RewardsController, YoutubeController, AdsController],
  providers: [
    InviteCodeRepository,
    InvitationRepository,
    YoutubeCheckRepository,
    PointEntryRepository,
    InvitationsService,
    YoutubeService,
    AdRewardsService,
    InviteRewardHandler,
    RewardCreditChecks,
  ],
})
export class RewardsModule {}
