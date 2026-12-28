import { Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { type AccessUser, CurrentUser } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodPipe } from '../../../core/http/zod.pipe'
import {
  type ChangeEmailDto,
  changeEmailSchema,
  type ChangePinDto,
  changePinSchema,
  type ConfirmDto,
  confirmSchema,
  sessionIdSchema,
} from '../dto/auth.dto'
import { AccountSecurityService } from '../services/account-security.service'
import { AuthService } from '../services/auth.service'
import { SessionService } from '../services/session.service'

/** Signed-in users: their devices, signing out, changing the PIN or email, confirming who they are. */
@ApiTags('App: signed in')
@ApiBearerAuth()
@Controller('auth')
export class AccountController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly security: AccountSecurityService,
  ) {}

  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('sign-out')
  signOut(@CurrentUser() user: AccessUser) {
    return this.sessions.signOut(user.sessionId)
  }

  @Get('sessions')
  listSessions(@CurrentUser() user: AccessUser) {
    return this.sessions.list(user.userId, user.sessionId)
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('sessions/:id/sign-out')
  signOutDevice(@CurrentUser() user: AccessUser, @Param('id', new ZodPipe(sessionIdSchema)) sessionId: string) {
    return this.sessions.signOutDevice(user.userId, sessionId)
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('pin/change')
  changePin(@CurrentUser() user: AccessUser, @ZodBody(changePinSchema) body: ChangePinDto) {
    return this.auth.changePin(user.userId, user.sessionId, body.currentPin, body.newPin)
  }

  /** Before a sensitive action (deleting the account, changing the email, withdrawing): the PIN or password again. */
  @HttpCode(HttpStatus.OK)
  @Post('confirm')
  confirm(@CurrentUser() user: AccessUser, @ZodBody(confirmSchema) body: ConfirmDto) {
    return this.security.confirm(user, body)
  }

  @HttpCode(HttpStatus.OK)
  @Post('email/change')
  changeEmail(@CurrentUser() user: AccessUser, @ZodBody(changeEmailSchema) body: ChangeEmailDto) {
    return this.security.changeEmail(user, body)
  }
}
