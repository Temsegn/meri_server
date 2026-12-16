import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import type { Response } from 'express'
import type { ErrorBody } from '../utils/errors'

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('Error')

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp()
    const res = http.getResponse<Response>()
    const requestId = http.getRequest<{ id?: string }>().id
    const { status, body } = this.toError(exception)
    if (status >= 500) this.logger.error(`id=${requestId ?? '-'} ${exception instanceof Error ? (exception.stack ?? exception.message) : String(exception)}`)
    if (res.headersSent) return
    res.status(status).json({ error: requestId ? { ...body, requestId } : body })
  }

  private toError(exception: unknown): { status: number; body: ErrorBody } {
    if (exception instanceof HttpException) {
      const status = exception.getStatus()
      const response = exception.getResponse()
      if (typeof response === 'object' && response && 'code' in response) {
        return { status, body: response as ErrorBody }
      }
      const message =
        typeof response === 'string'
          ? response
          : String((response as { message?: unknown }).message ?? exception.message)
      return { status, body: { code: HttpStatus[status] ?? 'ERROR', message } }
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError && exception.code === 'P2002') {
      return { status: 409, body: { code: 'CONFLICT', message: 'That record already exists.' } }
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError && exception.code === 'P2025') {
      return { status: 404, body: { code: 'NOT_FOUND', message: 'Record not found.' } }
    }
    if (exception instanceof Prisma.PrismaClientInitializationError || (exception instanceof Prisma.PrismaClientKnownRequestError && exception.code === 'P1001')) {
      return { status: 503, body: { code: 'UNAVAILABLE', message: 'The service is temporarily unavailable. Please try again.' } }
    }
    if ((exception as { type?: string })?.type === 'entity.too.large') {
      return { status: 413, body: { code: 'TOO_LARGE', message: 'That request is too large.' } }
    }
    if ((exception as { type?: string })?.type === 'entity.parse.failed') {
      return { status: 400, body: { code: 'BAD_JSON', message: 'The request body is not valid JSON.' } }
    }
    return { status: 500, body: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } }
  }
}
