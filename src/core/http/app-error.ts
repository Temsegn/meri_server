import { HttpException, type HttpStatus } from '@nestjs/common'

/** Field name → message the app shows under that field. */
export type FieldErrors = Record<string, string>

/** Every error the API sends: `{ error: { code, message, fields? } }`. Apps branch on `code`, never on `message`. */
export class AppError extends HttpException {
  constructor(status: HttpStatus, readonly code: string, message: string, readonly fields?: FieldErrors) {
    super(message, status)
  }
}
