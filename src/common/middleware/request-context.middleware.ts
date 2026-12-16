import { Logger } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'

const logger = new Logger('HTTP')
const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/

export type RequestWithId = Request & { id?: string }

/**
 * Gives every request an id (kept from a trusted proxy's X-Request-Id when well-formed), echoes it back,
 * and logs one line per request with status and latency. Errors carry the same id, so a user's
 * "it failed" report can be matched to the log line.
 */
export function requestContext(req: RequestWithId, res: Response, next: NextFunction) {
  const incoming = req.header('x-request-id')
  const id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID()
  req.id = id
  res.setHeader('x-request-id', id)
  const started = process.hrtime.bigint()
  res.on('finish', () => {
    if (req.path.endsWith('/health')) return
    const ms = Number(process.hrtime.bigint() - started) / 1e6
    const line = `${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${ms.toFixed(0)}ms id=${id}`
    if (res.statusCode >= 500) logger.error(line)
    else if (res.statusCode >= 400) logger.warn(line)
    else logger.log(line)
  })
  next()
}
