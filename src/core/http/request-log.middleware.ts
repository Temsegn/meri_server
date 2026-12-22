import { Injectable, Logger, type NestMiddleware } from '@nestjs/common'
import type { NextFunction, Request, Response } from 'express'
import { randomUUID } from 'node:crypto'

declare module 'express-serve-static-core' {
  interface Request {
    /** Sent back as X-Request-Id and in every error, so a user's report can be matched to the log line. */
    id: string
  }
}

/** Gives each request an id and logs one line when it finishes. Bodies are never logged: they hold codes and PINs. */
@Injectable()
export class RequestLogMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP')

  use(req: Request, res: Response, next: NextFunction) {
    req.id = randomUUID()
    res.setHeader('X-Request-Id', req.id)
    const started = performance.now()
    res.on('finish', () => {
      const line = `${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${Math.round(performance.now() - started)}ms id=${req.id}`
      if (res.statusCode >= 500) this.logger.error(line)
      else if (res.statusCode >= 400) this.logger.warn(line)
      else this.logger.log(line)
    })
    next()
  }
}
