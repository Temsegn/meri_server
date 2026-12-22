import { HttpStatus, type PipeTransform } from '@nestjs/common'
import type { ZodType, ZodTypeDef } from 'zod'
import { AppError, type FieldErrors } from './app-error'

/** Validates and shapes a body or query with a Zod schema; the first problem per field is reported. */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T, ZodTypeDef, unknown>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value)
    if (result.success) return result.data
    const fields: FieldErrors = {}
    for (const issue of result.error.issues) fields[issue.path.join('.') || 'body'] ??= issue.message
    throw new AppError(HttpStatus.BAD_REQUEST, 'VALIDATION', 'Check the highlighted fields.', fields)
  }
}
