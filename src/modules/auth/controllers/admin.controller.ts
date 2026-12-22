import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common'
import { Throttle } from '@nestjs/throttler'
import { type AccessUser, CurrentUser, Public, SuperAdmin } from '../../../core/access/access'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { ADMIN_RATE_LIMIT } from '../constants/auth.constants'
import {
  type AcceptInviteDto,
  acceptInviteSchema,
  type AdminSignInDto,
  adminSignInSchema,
  type AdminVerifyDto,
  adminVerifySchema,
  type ChangePasswordDto,
  changePasswordSchema,
  type ForgotPasswordDto,
  forgotPasswordSchema,
  type InviteAdminDto,
  inviteAdminSchema,
} from '../dto/admin.dto'
import { AdminAuthService } from '../services/admin-auth.service'

/** Admin website: sign-in (password, then SMS), invites, forgotten and changed passwords. */
@Throttle(ADMIN_RATE_LIMIT)
@Controller('auth/admin')
export class AdminController {
  constructor(private readonly admins: AdminAuthService) {}

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('sign-in')
  signIn(@Body(new ZodPipe(adminSignInSchema)) body: AdminSignInDto) {
    return this.admins.signIn(body.email, body.password)
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('sign-in/verify')
  verify(@Body(new ZodPipe(adminVerifySchema)) body: AdminVerifyDto) {
    return this.admins.verify(body.challenge, body.code, body.device)
  }

  @SuperAdmin()
  @Post('invite')
  invite(@CurrentUser() user: AccessUser, @Body(new ZodPipe(inviteAdminSchema)) body: InviteAdminDto) {
    return this.admins.invite(user.userId, body)
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('invite/accept')
  acceptInvite(@Body(new ZodPipe(acceptInviteSchema)) body: AcceptInviteDto) {
    return this.admins.acceptInvite(body)
  }

  /** Always 202, so the answer never tells whether the email belongs to an admin. */
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @Post('password/forgot')
  forgotPassword(@Body(new ZodPipe(forgotPasswordSchema)) body: ForgotPasswordDto) {
    return this.admins.forgotPassword(body.email)
  }

  @SuperAdmin()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('password/change')
  changePassword(@CurrentUser() user: AccessUser, @Body(new ZodPipe(changePasswordSchema)) body: ChangePasswordDto) {
    return this.admins.changePassword(user.userId, user.sessionId, body.currentPassword, body.newPassword)
  }
}
