import { Module } from '@nestjs/common'
import { CoreModule } from './core/core.module'
import { AuthModule } from './modules/auth/auth.module'
import { NotificationsModule } from './modules/notifications/notifications.module'
import { UsersModule } from './modules/users/users.module'

@Module({ imports: [CoreModule, UsersModule, AuthModule, NotificationsModule] })
export class AppModule {}
