import { Global, Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { SessionValidator } from '../../core/access/access'
import { AccessGuard } from '../../core/access/access.guard'
import { UsersModule } from '../users/users.module'
import { AccountController } from './controllers/account.controller'
import { AdminController } from './controllers/admin.controller'
import { AuthController } from './controllers/auth.controller'
import { EndSessionsHandler } from './events/end-sessions.handler'
import { AuthCleanupJob } from './jobs/auth-cleanup.job'
import { AdminInviteRepository } from './repositories/admin-invite.repository'
import { CredentialRepository } from './repositories/credential.repository'
import { PhoneCodeRepository } from './repositories/phone-code.repository'
import { SessionRepository } from './repositories/session.repository'
import { AccountSecurityService } from './services/account-security.service'
import { AdminAuthService } from './services/admin-auth.service'
import { AuthService } from './services/auth.service'
import { CredentialService } from './services/credential.service'
import { PhoneVerificationService } from './services/phone-verification.service'
import { SessionService } from './services/session.service'

/** Global only to share core's SessionValidator, so other modules can check a session without importing auth. */
@Global()
@Module({
  imports: [UsersModule],
  controllers: [AuthController, AccountController, AdminController],
  providers: [
    AuthService,
    AdminAuthService,
    AccountSecurityService,
    PhoneVerificationService,
    SessionService,
    CredentialService,
    CredentialRepository,
    PhoneCodeRepository,
    SessionRepository,
    AdminInviteRepository,
    AuthCleanupJob,
    EndSessionsHandler,
    // Auth owns sessions, so it answers the access guard's "is this session live?" and switches the guard on.
    { provide: SessionValidator, useExisting: SessionService },
    { provide: APP_GUARD, useClass: AccessGuard },
  ],
  exports: [SessionValidator],
})
export class AuthModule {}
