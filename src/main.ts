import { Logger } from '@nestjs/common'
import type { Server } from 'node:http'
import { createApp } from './app'
import { env } from './core/config/env'
import { watchProcess } from './core/process'

async function bootstrap() {
  watchProcess('API')
  const app = await createApp()
  const server = app.getHttpServer() as Server
  // The load balancer reuses idle connections; Node must keep them open longer than it does, or requests hit a
  // connection Node just closed (random 502s under load).
  server.keepAliveTimeout = 65_000
  server.headersTimeout = 66_000
  server.requestTimeout = env.HTTP_REQUEST_TIMEOUT_SECONDS * 1_000
  await app.listen(env.PORT)
  new Logger('Meri').log(`API listening on port ${env.PORT}`)
}

void bootstrap()
