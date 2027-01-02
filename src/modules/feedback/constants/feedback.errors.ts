import { HttpStatus } from '@nestjs/common'
import { AppError } from '../../../core/http/app-error'

/** How many a user may send in a day. */
export const FEEDBACK_PER_DAY = 10

/** Every error the feedback module sends. */
export const FeedbackErrors = {
  notFound: () => new AppError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'This feedback doesn’t exist.'),
  tooMany: () => new AppError(HttpStatus.TOO_MANY_REQUESTS, 'TOO_MANY_FEEDBACK', 'You’ve sent a lot today. Thank you! Write again tomorrow.'),
}
