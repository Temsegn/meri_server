import { Injectable, Logger } from '@nestjs/common'
import { readFileSync } from 'node:fs'
import { env } from '../config/env'
import { fcmSender, type PushMessage, type PushResult, serviceAccountSchema } from './fcm'

/**
 * Sends one push message to one device. Callers queue it (the notifications module does) so a slow or failing push
 * service never holds up a request; a push failure never stops the rest of Meri from working.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name)
  private sender?: ReturnType<typeof fcmSender>

  get printsOnly() {
    return env.PUSH_PROVIDER === 'console'
  }

  async deliver(token: string, message: PushMessage): Promise<PushResult> {
    if (this.printsOnly) {
      this.logger.log(`[console push] ${message.title}: ${message.body}`)
      return 'sent'
    }
    return this.fcm()(token, message)
  }

  /** Read once, on the first push: the key file stays out of memory until it's needed. */
  private fcm() {
    if (!this.sender) {
      const file = env.FIREBASE_SERVICE_ACCOUNT_FILE
      if (!file) throw new Error('FIREBASE_SERVICE_ACCOUNT_FILE is not set.') // env.ts already refuses to start without it
      this.sender = fcmSender(serviceAccountSchema.parse(JSON.parse(readFileSync(file, 'utf8'))))
    }
    return this.sender
  }
}
