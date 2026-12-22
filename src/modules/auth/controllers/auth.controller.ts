import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common'
import { Throttle } from '@nestjs/throttler'
import { Public } from '../../../core/access/access'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { AUTH_RATE_LIMIT } from '../constants/auth.constants'
import {
  type RefreshDto,
  refreshSchema,
  type RegisterDto,
  registerSchema,
  type ResetPinDto,
  resetPinSchema,
  type SendCodeDto,
  sendCodeSchema,
  type SignInDto,
  signInSchema,
  type VerifyCodeDto,
  verifyCodeSchema,
} from '../dto/auth.dto'
import { AuthService } from '../services/auth.service'
import { PhoneVerificationService } from '../services/phone-verification.service'
import { SessionService } from '../services/session.service'

/** App sign-up and sign-in: phone/code → phone/verify → register, sign-in or pin/reset; then refresh. */
@Public()
@Throttle(AUTH_RATE_LIMIT)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly phone: PhoneVerificationService,
    private readonly sessions: SessionService,
  ) {}

  @HttpCode(HttpStatus.OK)
  @Post('phone/code')
  sendCode(@Body(new ZodPipe(sendCodeSchema)) body: SendCodeDto) {
    return this.phone.sendCode(body.phone)
  }

  @HttpCode(HttpStatus.OK)
  @Post('phone/verify')
  verifyCode(@Body(new ZodPipe(verifyCodeSchema)) body: VerifyCodeDto) {
    return this.auth.verifyCode(body.phone, body.code)
  }

  @Post('register')
  register(@Body(new ZodPipe(registerSchema)) body: RegisterDto) {
    return this.auth.register(body)
  }

  @HttpCode(HttpStatus.OK)
  @Post('sign-in')
  signIn(@Body(new ZodPipe(signInSchema)) body: SignInDto) {
    return this.auth.signIn(body)
  }

  @HttpCode(HttpStatus.OK)
  @Post('pin/reset')
  resetPin(@Body(new ZodPipe(resetPinSchema)) body: ResetPinDto) {
    return this.auth.resetPin(body)
  }

  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  refresh(@Body(new ZodPipe(refreshSchema)) body: RefreshDto) {
    return this.sessions.refresh(body.refreshToken)
  }
}
