import { Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { type AccessUser, CurrentUser } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { type ChangePinDto, changePinSchema, sessionIdSchema } from '../dto/auth.dto'
import { AuthService } from '../services/auth.service'
import { SessionService } from '../services/session.service'

/** Signed-in users: their devices, signing out, changing the PIN. */
@ApiTags('App: signed in')
@ApiBearerAuth()
@Controller('auth')
export class AccountController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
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
}
