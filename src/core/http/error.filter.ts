import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common'
import { ThrottlerException } from '@nestjs/throttler'
import type { Request, Response } from 'express'
import { AppError, type FieldErrors } from './app-error'

type Body = { error: { code: string; message: string; fields?: FieldErrors; requestId: string } }

/** Turns every thrown error into the one error shape. Unknown errors are logged and never leak details. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('Error')

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp()
    const req = http.getRequest<Request>()
    const res = http.getResponse<Response>()
    const { status, code, message, fields } = this.describe(exception, req.id)
    if (status === HttpStatus.SERVICE_UNAVAILABLE || status === HttpStatus.TOO_MANY_REQUESTS) res.setHeader('Retry-After', '5')
    const body: Body = { error: { code, message, ...(fields ? { fields } : {}), requestId: req.id } }
    res.status(status).json(body)
  }

  private describe(exception: unknown, requestId: string) {
    if (exception instanceof AppError) {
      return { status: exception.getStatus(), code: exception.code, message: exception.message, fields: exception.fields }
    }
    if (exception instanceof ThrottlerException) {
      return { status: HttpStatus.TOO_MANY_REQUESTS, code: 'TOO_MANY_REQUESTS', message: 'Too many requests. Please wait a moment.' }
    }
    const status = clientErrorStatus(exception)
    if (status) {
      // Nest's and Express's own errors: unknown route (404), malformed JSON (400), body too large (413).
      return { status, code: HttpStatus[status] ?? 'BAD_REQUEST', message: status === 404 ? 'Not found.' : 'The request could not be read.' }
    }
    this.logger.error(`id=${requestId} ${exception instanceof Error ? (exception.stack ?? exception.message) : String(exception)}`)
    return { status: HttpStatus.INTERNAL_SERVER_ERROR, code: 'INTERNAL', message: 'Something went wrong. Please try again.' }
  }
}

/** The 4xx status of a framework error (Nest's HttpException, or Express's body parser), or undefined. */
function clientErrorStatus(exception: unknown) {
  const status =
    exception instanceof HttpException
      ? exception.getStatus()
      : (exception as { status?: unknown; expose?: unknown } | null)?.expose === true
        ? (exception as { status: unknown }).status
        : undefined
  return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined
}
