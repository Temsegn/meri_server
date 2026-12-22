import { Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { SessionValidator } from '../../core/access/access'
import { AccessGuard } from '../../core/access/access.guard'
import { UsersModule } from '../users/users.module'
import { AccountController } from './controllers/account.controller'
import { AuthController } from './controllers/auth.controller'
import { PhoneCodeRepository } from './repositories/phone-code.repository'
import { SessionRepository } from './repositories/session.repository'
import { AuthService } from './services/auth.service'
import { PhoneVerificationService } from './services/phone-verification.service'
import { SessionService } from './services/session.service'

@Module({
  imports: [UsersModule],
  controllers: [AuthController, AccountController],
  providers: [
    AuthService,
    PhoneVerificationService,
    SessionService,
    PhoneCodeRepository,
    SessionRepository,
    // Auth owns sessions, so it answers the access guard's "is this session live?" and switches the guard on.
    { provide: SessionValidator, useExisting: SessionService },
    { provide: APP_GUARD, useClass: AccessGuard },
  ],
})
export class AuthModule {}
