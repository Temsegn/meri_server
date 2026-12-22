import { Logger } from '@nestjs/common'
import { createApp } from './app'
import { env } from './core/config/env'

async function bootstrap() {
  const app = await createApp()
  await app.listen(env.PORT)
  new Logger('Meri').log(`API listening on port ${env.PORT}`)
}

void bootstrap()
