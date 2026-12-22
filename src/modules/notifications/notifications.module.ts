import { Module } from '@nestjs/common'
import { NotificationsController } from './controllers/notifications.controller'
import { SecurityAlertsHandler } from './events/security-alerts.handler'
import { PushDeliveryJob } from './jobs/push-delivery.job'
import { DeviceTokenRepository } from './repositories/device-token.repository'
import { NotificationRepository } from './repositories/notification.repository'
import { NotificationSettingsRepository } from './repositories/notification-settings.repository'
import { NotificationsService } from './services/notifications.service'

@Module({
  controllers: [NotificationsController],
  providers: [
    NotificationRepository,
    DeviceTokenRepository,
    NotificationSettingsRepository,
    NotificationsService,
    PushDeliveryJob,
    SecurityAlertsHandler,
  ],
})
export class NotificationsModule {}
