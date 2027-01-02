import { Module } from '@nestjs/common'
import { UsersModule } from '../users/users.module'
import { AdminMessagesController } from './controllers/admin-messages.controller'
import { NotificationsController } from './controllers/notifications.controller'
import { PremiumNoticesHandler } from './events/premium-notices.handler'
import { RewardNoticesHandler } from './events/reward-notices.handler'
import { WithdrawalNoticesHandler } from './events/withdrawal-notices.handler'
import { SecurityAlertsHandler } from './events/security-alerts.handler'
import { BroadcastJob } from './jobs/broadcast.job'
import { PushDeliveryJob } from './jobs/push-delivery.job'
import { BroadcastRepository } from './repositories/broadcast.repository'
import { DeviceTokenRepository } from './repositories/device-token.repository'
import { NotificationRepository } from './repositories/notification.repository'
import { NotificationSettingsRepository } from './repositories/notification-settings.repository'
import { AdminMessagesService } from './services/admin-messages.service'
import { NotificationsService } from './services/notifications.service'

@Module({
  imports: [UsersModule],
  controllers: [NotificationsController, AdminMessagesController],
  providers: [
    NotificationRepository,
    DeviceTokenRepository,
    NotificationSettingsRepository,
    BroadcastRepository,
    NotificationsService,
    AdminMessagesService,
    PushDeliveryJob,
    BroadcastJob,
    SecurityAlertsHandler,
    PremiumNoticesHandler,
    RewardNoticesHandler,
    WithdrawalNoticesHandler,
  ],
  exports: [AdminMessagesService],
})
export class NotificationsModule {}
