import { Module } from '@nestjs/common'
import { NotificationsController } from './controllers/notifications.controller'
import { DeviceTokenRepository } from './repositories/device-token.repository'
import { NotificationRepository } from './repositories/notification.repository'
import { NotificationsService } from './services/notifications.service'

@Module({ controllers: [NotificationsController], providers: [NotificationRepository, DeviceTokenRepository, NotificationsService] })
export class NotificationsModule {}
