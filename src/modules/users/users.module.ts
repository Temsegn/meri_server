import { Module } from '@nestjs/common'
import { MeController } from './controllers/me.controller'
import { UserRepository } from './repositories/user.repository'
import { UsersService } from './services/users.service'

@Module({ controllers: [MeController], providers: [UserRepository, UsersService], exports: [UsersService] })
export class UsersModule {}
