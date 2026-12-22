import { HttpStatus } from '@nestjs/common'
import { AppError } from '../../../core/http/app-error'

/** Every error the users module sends. */
export const UsersErrors = {
  emailTaken: () => new AppError(HttpStatus.CONFLICT, 'EMAIL_TAKEN', 'This email already belongs to an account.'),
  phoneTaken: () => new AppError(HttpStatus.CONFLICT, 'PHONE_TAKEN', 'This number already has an account. Sign in instead.'),
  adminCannotDelete: () => new AppError(HttpStatus.FORBIDDEN, 'USE_ADMIN_TEAM', 'Super admins are removed by another super admin.'),
}
