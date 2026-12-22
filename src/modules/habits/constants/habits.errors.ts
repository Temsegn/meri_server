import { HttpStatus } from '@nestjs/common'
import { AppError } from '../../../core/http/app-error'
import { SYNC_LIMITS } from '../../../core/sync/sync'

/** Every error the habits module sends. */
export const HabitsErrors = {
  tooManyChanges: () =>
    new AppError(HttpStatus.PAYLOAD_TOO_LARGE, 'TOO_MANY_CHANGES', `Send at most ${SYNC_LIMITS.changes} changes at a time.`),
}
