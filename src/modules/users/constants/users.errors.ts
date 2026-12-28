import { HttpStatus } from '@nestjs/common'
import { AppError } from '../../../core/http/app-error'

/** Every error the users module sends. */
export const UsersErrors = {
  emailTaken: () => new AppError(HttpStatus.CONFLICT, 'EMAIL_TAKEN', 'This email already belongs to an account.'),
  phoneTaken: () => new AppError(HttpStatus.CONFLICT, 'PHONE_TAKEN', 'This number is already on another account.', { phone: 'Already used.' }),
  adminCannotDelete: () => new AppError(HttpStatus.FORBIDDEN, 'USE_ADMIN_TEAM', 'Super admins are removed by another super admin.'),
  notFound: () => new AppError(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'There is no such user.'),
  cannotSuspendAdmin: () => new AppError(HttpStatus.CONFLICT, 'USE_ADMIN_TEAM', 'Super admins can’t be suspended. Remove them from the team instead.'),
  cannotRemoveSelf: () => new AppError(HttpStatus.CONFLICT, 'CANNOT_REMOVE_SELF', 'You can’t remove yourself. Ask another super admin.'),
  lastAdmin: () => new AppError(HttpStatus.CONFLICT, 'LAST_SUPER_ADMIN', 'Meri always needs at least one super admin.'),
}
