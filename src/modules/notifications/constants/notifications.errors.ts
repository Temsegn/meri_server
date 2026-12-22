import { HttpStatus } from '@nestjs/common'
import { AppError } from '../../../core/http/app-error'

/** Every error the notifications module sends. */
export const NotificationsErrors = {
  notFound: () => new AppError(HttpStatus.NOT_FOUND, 'NOTIFICATION_NOT_FOUND', 'There is no such notification.'),
}
