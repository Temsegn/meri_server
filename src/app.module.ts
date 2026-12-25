import { Module } from '@nestjs/common'
import { CoreModule } from './core/core.module'
import { AuthModule } from './modules/auth/auth.module'
import { FinanceModule } from './modules/finance/finance.module'
import { FoodModule } from './modules/food/food.module'
import { FilesModule } from './modules/files/files.module'
import { VaultModule } from './modules/vault/vault.module'
import { HabitsModule } from './modules/habits/habits.module'
import { NotesModule } from './modules/notes/notes.module'
import { NotificationsModule } from './modules/notifications/notifications.module'
import { PaymentsModule } from './modules/payments/payments.module'
import { RemindersModule } from './modules/reminders/reminders.module'
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module'
import { TasksModule } from './modules/tasks/tasks.module'
import { UsersModule } from './modules/users/users.module'

@Module({ imports: [CoreModule, UsersModule, AuthModule, NotificationsModule, HabitsModule, TasksModule, NotesModule, RemindersModule, FinanceModule, FoodModule, FilesModule, VaultModule, SubscriptionsModule, PaymentsModule] })
export class AppModule {}
