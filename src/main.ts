import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import cookieParser from 'cookie-parser'
import helmet from 'helmet'
import { json, raw } from 'express'
import { env } from './core/config/env'
import { Logger } from '@nestjs/common'
import { AppModule } from './app.module'
import { requestContext } from './common/middleware/request-context.middleware'

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule)
  app.setGlobalPrefix('api/v1')
  app.set('trust proxy', 1)
  app.use(requestContext)
  app.use(helmet())
  app.use(cookieParser())
  // Larger bodies only where needed: app data sync (photos are embedded), AI context, and raw file uploads.
  app.use('/api/v1/sync/push', json({ limit: '8mb' }))
  app.use('/api/v1/assistant', json({ limit: '1mb' }))
  app.use('/api/v1/sync/blobs', raw({ type: () => true, limit: '26mb' }))
  app.useBodyParser('json', { limit: '100kb' })
  const allowedOrigins = new Set([
    env.CLIENT_URL,
    ...env.CLIENT_URLS.split(',').map((origin) => origin.trim()).filter(Boolean),
  ])
  const localDevelopmentOrigin = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/
  app.enableCors({
    origin: (origin, callback) => {
      callback(
        null,
        origin === undefined ||
          allowedOrigins.has(origin) ||
          (env.NODE_ENV !== 'production' && localDevelopmentOrigin.test(origin)),
      )
    },
    credentials: true,
  })
  app.enableShutdownHooks()
  await app.listen(env.PORT)
  // Outlive the load balancer's idle timeout so it never reuses a socket we already closed (random 502s).
  const server = app.getHttpServer()
  server.keepAliveTimeout = 65_000
  server.headersTimeout = 66_000
  server.requestTimeout = 120_000
  console.log(`Meri API ready on http://localhost:${env.PORT}/api/v1`)
}

const log = new Logger('Process')
process.on('unhandledRejection', (reason) => log.error(`Unhandled rejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}`))
process.on('uncaughtException', (error) => {
  log.error(`Uncaught exception: ${error.stack ?? error.message}`)
  process.exit(1)
})

void bootstrap().catch((error: unknown) => {
  log.error(`Failed to start: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
  process.exit(1)
})
