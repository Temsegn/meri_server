import { Module } from '@nestjs/common'
import { NotificationsModule } from '../notifications/notifications.module'
import { UsersModule } from '../users/users.module'
import { AdminFeedbackController } from './controllers/admin-feedback.controller'
import { FeedbackController } from './controllers/feedback.controller'
import { FeedbackRepository } from './repositories/feedback.repository'
import { FeedbackService } from './services/feedback.service'

@Module({ imports: [NotificationsModule, UsersModule], controllers: [FeedbackController, AdminFeedbackController], providers: [FeedbackRepository, FeedbackService] })
export class FeedbackModule {}
