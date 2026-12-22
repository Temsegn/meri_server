import { Module } from '@nestjs/common'
import { AdminUsersController } from './controllers/admin-users.controller'
import { MeController } from './controllers/me.controller'
import { UserRepository } from './repositories/user.repository'
import { AdminUsersService } from './services/admin-users.service'
import { UsersService } from './services/users.service'

@Module({ controllers: [MeController, AdminUsersController], providers: [UserRepository, UsersService, AdminUsersService], exports: [UsersService] })
export class UsersModule {}
