import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import helmet from 'helmet'
import { AppModule } from './app.module'
import { env } from './core/config/env'

/** The configured app, not yet listening. Used by main.ts and by the tests. */
export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: env.NODE_ENV === 'test' ? false : undefined,
    bodyParser: false,
  })
  // One proxy (Render's load balancer) sits in front, so req.ip is the caller's address.
  app.set('trust proxy', 1)
  app.use(helmet())
  app.useBodyParser('json', { limit: '100kb' })
  app.enableCors({ origin: env.CORS_ORIGINS, credentials: false })
  app.setGlobalPrefix('api/v1')
  app.enableShutdownHooks()
  return app
}
