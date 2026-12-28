import { Controller, HttpCode, HttpStatus, Post } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import { Public } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { AUTH_RATE_LIMIT } from '../constants/auth.constants'
import {
  type RefreshDto,
  refreshSchema,
  type RegisterDto,
  registerSchema,
  type ResetPinDto,
  resetPinSchema,
  type RestoreDto,
  restoreSchema,
  type SendCodeDto,
  sendCodeSchema,
  type SignInDto,
  signInSchema,
  type VerifyCodeDto,
  verifyCodeSchema,
} from '../dto/auth.dto'
import { AuthService } from '../services/auth.service'
import { EmailVerificationService } from '../services/email-verification.service'
import { SessionService } from '../services/session.service'

/** App sign-up: email/code → email/verify → register. Sign-in: email and PIN. Forgot PIN or restore: email/code → email/verify → pin/reset or restore. */
@ApiTags('App: sign up and sign in')
@Public()
@Throttle(AUTH_RATE_LIMIT)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly email: EmailVerificationService,
    private readonly sessions: SessionService,
  ) {}

  @HttpCode(HttpStatus.OK)
  @Post('email/code')
  sendCode(@ZodBody(sendCodeSchema) body: SendCodeDto) {
    return this.email.sendCode(body.email)
  }

  @HttpCode(HttpStatus.OK)
  @Post('email/verify')
  verifyCode(@ZodBody(verifyCodeSchema) body: VerifyCodeDto) {
    return this.auth.verifyCode(body.email, body.code)
  }

  @Post('register')
  register(@ZodBody(registerSchema) body: RegisterDto) {
    return this.auth.register(body)
  }

  @HttpCode(HttpStatus.OK)
  @Post('sign-in')
  signIn(@ZodBody(signInSchema) body: SignInDto) {
    return this.auth.signIn(body)
  }

  @HttpCode(HttpStatus.OK)
  @Post('pin/reset')
  resetPin(@ZodBody(resetPinSchema) body: ResetPinDto) {
    return this.auth.resetPin(body)
  }

  /** After email/verify answered `deleted: true`. */
  @HttpCode(HttpStatus.OK)
  @Post('restore')
  restore(@ZodBody(restoreSchema) body: RestoreDto) {
    return this.auth.restore(body)
  }

  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  refresh(@ZodBody(refreshSchema) body: RefreshDto) {
    return this.sessions.refresh(body.refreshToken)
  }
}
