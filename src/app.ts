import { ConsoleLogger } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import helmet from 'helmet'
import { AppModule } from './app.module'
import { env } from './core/config/env'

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
  app.useBodyParser('json', { limit: '100kb' })
  app.enableCors({ origin: env.CORS_ORIGINS, credentials: false })
  app.setGlobalPrefix('api/v1')
  app.enableShutdownHooks()
  // API docs for development only: production doesn't show its map to the public.
  if (env.NODE_ENV === 'development') {
    const config = new DocumentBuilder().setTitle('Meri API').setVersion('1').addBearerAuth().build()
    SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, config))
  }
  return app
}

/** JSON lines in production (or LOG_FORMAT=json), readable text elsewhere. */
export const appLogger = () => {
  const json = (env.LOG_FORMAT ?? (env.NODE_ENV === 'production' ? 'json' : 'text')) === 'json'
  return new ConsoleLogger({ json, colors: !json })
}
