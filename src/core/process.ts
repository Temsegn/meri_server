import { Logger } from '@nestjs/common'

/**
 * Last-resort handlers. A promise nobody awaited is logged, not fatal. An exception that escaped everything leaves the
 * process in an unknown state, so it is logged and the process exits; the platform starts a fresh one.
 */
export function watchProcess(name: string) {
  const logger = new Logger(name)
  process.on('unhandledRejection', (reason) => {
    logger.error(`Unhandled rejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}`)
  })
  process.on('uncaughtException', (error) => {
    logger.error(`Uncaught exception, exiting: ${error.stack ?? error.message}`)
    process.exit(1)
  })
}
