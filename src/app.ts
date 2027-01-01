import { ConsoleLogger } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { json } from 'express'
import helmet from 'helmet'
import { AppModule } from './app.module'
import { env } from './core/config/env'
import { setupApiDocs } from './core/http/api-docs'

/** The configured app, not yet listening. Used by main.ts and by the tests. */
export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: env.NODE_ENV === 'test' ? false : appLogger(),
    bodyParser: false,
    // Keeps each request's exact bytes beside the parsed body, for checking webhook signatures.
    rawBody: true,
  })
  // One proxy (Render's load balancer) sits in front, so req.ip is the caller's address.
  app.set('trust proxy', 1)
  app.use(helmet())
  // The assistant is sent the conversation and a summary of the user's data; Amharic takes 3 bytes a letter.
  app.use('/api/v1/assistant', json({ limit: '512kb' }))
  app.useBodyParser('json', { limit: '100kb' })
  app.enableCors({ origin: env.CORS_ORIGINS, credentials: false })
  app.setGlobalPrefix('api/v1')
  app.enableShutdownHooks()
  // API docs at /api/docs, on unless API_DOCS=false. Protected routes still need a signed-in caller.
  if (env.API_DOCS) setupApiDocs(app)
  return app
}

/** JSON lines in production (or LOG_FORMAT=json), readable text elsewhere. */
export const appLogger = () => {
  const json = (env.LOG_FORMAT ?? (env.NODE_ENV === 'production' ? 'json' : 'text')) === 'json'
  return new ConsoleLogger({ json, colors: !json })
}
