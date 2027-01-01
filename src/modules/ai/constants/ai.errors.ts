import { HttpStatus } from '@nestjs/common'
import { AppError } from '../../../core/http/app-error'

/** Every error the ai module sends. The app shows and translates the messages, so they hold no numbers. */
export const AiErrors = {
  unavailable: () => new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'AI_UNAVAILABLE', 'Meri Assistant isn’t available right now. Try again later.'),
  busy: () => new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'AI_BUSY', 'Meri Assistant is busy right now. Please try again in a moment.'),
  noAnswer: () => new AppError(HttpStatus.UNPROCESSABLE_ENTITY, 'AI_NO_ANSWER', 'Meri couldn’t answer that. Try saying it another way.'),
  noteTooLong: () => new AppError(HttpStatus.UNPROCESSABLE_ENTITY, 'AI_TOO_LONG', 'This note is too long for Meri AI. Try a shorter part of it.'),
  freeLimit: () => new AppError(HttpStatus.FORBIDDEN, 'AI_LIMIT_REACHED', 'You’ve used all your free questions to Meri. Get Premium to keep asking.'),
  dayLimit: () => new AppError(HttpStatus.FORBIDDEN, 'AI_LIMIT_REACHED', 'You’ve used all your questions for today. You can ask Meri again tomorrow.'),
  monthLimit: () => new AppError(HttpStatus.FORBIDDEN, 'AI_LIMIT_REACHED', 'You’ve used all your questions for this month. You can ask Meri again next month.'),
  speechLimit: () => new AppError(HttpStatus.FORBIDDEN, 'AI_LIMIT_REACHED', 'You’ve talked to Meri a lot today. You can type instead, or talk again tomorrow.'),
  badAudio: () => new AppError(HttpStatus.BAD_REQUEST, 'AUDIO_INVALID', 'This recording couldn’t be read. Please try again.'),
}
