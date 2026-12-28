import { HttpStatus } from '@nestjs/common'
import { AppError } from '../../../core/http/app-error'

/** Every error the subscriptions module sends. */
export const SubscriptionsErrors = {
  userNotFound: () => new AppError(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'There is no such app user.'),
  premiumRequired: () => new AppError(HttpStatus.FORBIDDEN, 'PREMIUM_REQUIRED', 'Upgrade to Premium to start earning.'),
  notPremium: () => new AppError(HttpStatus.CONFLICT, 'NOT_PREMIUM', 'This user doesn’t have Premium.'),
}
