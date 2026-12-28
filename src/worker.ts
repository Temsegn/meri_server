import { Logger } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { appLogger } from './app'
import { AppModule } from './app.module'
import { env } from './core/config/env'
import { watchProcess } from './core/process'

/**
 * Background jobs only, no HTTP: run one or more of these and set RUN_JOBS=false on the API instances, so a burst of
 * jobs never competes with requests for CPU or database connections.
 */
async function bootstrap() {
  if (!env.RUN_JOBS) throw new Error('The worker runs jobs: unset RUN_JOBS or set it to true.')
  watchProcess('Worker')
  const app = await NestFactory.createApplicationContext(AppModule, { logger: appLogger() })
  app.enableShutdownHooks()
  new Logger('Meri').log('Worker running background jobs')
}

void bootstrap()
