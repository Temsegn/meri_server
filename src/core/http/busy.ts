import { HttpStatus } from '@nestjs/common'
import { AppError } from './app-error'

/** 503 with Retry-After (set by the error filter): the app waits and tries again. */
export const busy = () => new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'BUSY', 'Meri is busy right now. Please try again in a moment.')
