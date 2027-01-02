import { Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import { idSchema } from '../../../common/validation/id'
import { type AccessUser, CurrentUser, Public, SuperAdmin } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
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
  type ResetPasswordDto,
  resetPasswordSchema,
  type VerifyResetDto,
  verifyResetSchema,
} from '../dto/admin.dto'
import { AdminAuthService } from '../services/admin-auth.service'

/** Admin website: sign-in (password, then an emailed code), invites, forgotten and changed passwords. */
@ApiTags('Admin: Sign in and access')
@Throttle(ADMIN_RATE_LIMIT)
@Controller('auth/admin')
export class AdminController {
  constructor(private readonly admins: AdminAuthService) {}

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('sign-in')
  signIn(@ZodBody(adminSignInSchema) body: AdminSignInDto) {
    return this.admins.signIn(body.email, body.password)
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('sign-in/verify')
  verify(@ZodBody(adminVerifySchema) body: AdminVerifyDto) {
    return this.admins.verify(body.challenge, body.code, body.device)
  }

  @ApiBearerAuth()
  @SuperAdmin()
  @Post('invite')
  invite(@CurrentUser() user: AccessUser, @ZodBody(inviteAdminSchema) body: InviteAdminDto) {
    return this.admins.invite(user.userId, body)
  }

  /** The emailed link stops working. */
  @ApiBearerAuth()
  @SuperAdmin()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('invite/:id/cancel')
  cancelInvite(@CurrentUser() user: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string) {
    return this.admins.cancelInvite(user.userId, id)
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('invite/accept')
  acceptInvite(@ZodBody(acceptInviteSchema) body: AcceptInviteDto) {
    return this.admins.acceptInvite(body)
  }

  /** Always 202, so the answer never tells whether the email belongs to an admin. */
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @Post('password/forgot')
  forgotPassword(@ZodBody(forgotPasswordSchema) body: ForgotPasswordDto) {
    return this.admins.forgotPassword(body.email)
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('password/verify')
  verifyReset(@ZodBody(verifyResetSchema) body: VerifyResetDto) {
    return this.admins.verifyReset(body.email, body.code)
  }

  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('password/reset')
  resetPassword(@ZodBody(resetPasswordSchema) body: ResetPasswordDto) {
    return this.admins.resetPassword(body.proof, body.newPassword)
  }

  @ApiBearerAuth()
  @SuperAdmin()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('password/change')
  changePassword(@CurrentUser() user: AccessUser, @ZodBody(changePasswordSchema) body: ChangePasswordDto) {
    return this.admins.changePassword(user.userId, user.sessionId, body.currentPassword, body.newPassword)
  }
}
