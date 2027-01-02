import { HttpStatus } from '@nestjs/common'
import { AppError } from '../../../core/http/app-error'

/** Every error the subscriptions module sends. */
export const SubscriptionsErrors = {
  userNotFound: () => new AppError(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'There is no such app user.'),
  premiumRequired: () => new AppError(HttpStatus.FORBIDDEN, 'PREMIUM_REQUIRED', 'Upgrade to Premium to start earning.'),
  planNotFound: () => new AppError(HttpStatus.NOT_FOUND, 'PLAN_NOT_FOUND', 'This plan isn’t sold any more. Choose another one.'),
  sameLength: (name: string) => new AppError(HttpStatus.CONFLICT, 'PLAN_EXISTS', `${name} already has this length. Edit that plan.`),
  sameName: () => new AppError(HttpStatus.CONFLICT, 'PLAN_EXISTS', 'Another plan has this name.'),
  notPremium: () => new AppError(HttpStatus.CONFLICT, 'NOT_PREMIUM', 'This user doesn’t have Premium.'),
}
