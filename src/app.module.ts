import { Module } from '@nestjs/common'
import { CoreModule } from './core/core.module'
import { AuthModule } from './modules/auth/auth.module'
import { HabitsModule } from './modules/habits/habits.module'
import { NotificationsModule } from './modules/notifications/notifications.module'
import { PaymentsModule } from './modules/payments/payments.module'
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module'
import { UsersModule } from './modules/users/users.module'

@Module({ imports: [CoreModule, UsersModule, AuthModule, NotificationsModule, HabitsModule, SubscriptionsModule, PaymentsModule] })
export class AppModule {}
