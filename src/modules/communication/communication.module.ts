import { Global, Module } from '@nestjs/common'
import { NotificationsController } from './notifications/notifications.controller'
import { NotificationsService } from './notifications/notifications.service'

/** Messages to users: in-app notifications and email (push comes later). */
@Global()
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class CommunicationModule {}
