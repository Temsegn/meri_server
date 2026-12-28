import { Injectable, Logger, type NestMiddleware } from '@nestjs/common'
import type { NextFunction, Request, Response } from 'express'
import { randomUUID } from 'node:crypto'
import { MetricsService } from '../metrics/metrics.service'

declare module 'express-serve-static-core' {
  interface Request {
    /** Sent back as X-Request-Id and in every error, so a user's report can be matched to the log line. */
    id: string
  }
}

/** The route pattern ("/api/v1/notes/:id"), never the raw path, so ids stay out of metrics. */
const routeOf = (req: Request) => (req.route ? `${req.baseUrl}${(req.route as { path: string }).path}` : 'unmatched')

/**
 * Gives each request an id, logs one line when it finishes and records it for /metrics. Bodies, query strings and
 * tokens are never logged: they hold codes and PINs.
 */
@Injectable()
export class RequestLogMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP')

  constructor(private readonly metrics: MetricsService) {}

  use(req: Request, res: Response, next: NextFunction) {
    req.id = randomUUID()
    res.setHeader('X-Request-Id', req.id)
    const started = performance.now()
    res.on('finish', () => {
      const ms = performance.now() - started
      const route = routeOf(req)
      this.metrics.request(req.method, route, res.statusCode, ms / 1_000)
      const line = { method: req.method, path: req.originalUrl.split('?')[0], route, status: res.statusCode, ms: Math.round(ms), requestId: req.id, userId: req.user?.userId }
      if (res.statusCode >= 500) this.logger.error(line)
      else if (res.statusCode >= 400) this.logger.warn(line)
      else this.logger.log(line)
    })
    next()
  }
}
