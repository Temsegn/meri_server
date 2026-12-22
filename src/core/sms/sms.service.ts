import { HttpStatus, Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { env } from '../config/env'
import { PrismaService } from '../database/prisma.service'
import { AppError } from '../http/app-error'
import { JobQueue } from '../queue/job-queue.service'
import { sendWithAfroMessage } from './afromessage'

type Sms = { phone: string; text: string }

const unavailable = () => new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'SMS_UNAVAILABLE', 'We can’t send text messages right now. Please try again later.')

/**
 * Text messages go through the job queue: the request answers at once, and a provider hiccup is retried.
 * A daily cap protects the SMS budget.
 */
@Injectable()
export class SmsService implements OnModuleInit {
  private readonly logger = new Logger(SmsService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobQueue,
  ) {}

  onModuleInit() {
    // Codes expire within minutes, so a few quick retries are enough.
    this.jobs.handle<Sms>('sms.send', (sms) => this.deliver(sms), { maxAttempts: 3 })
  }

  /** True when texts are only printed (development), so a caller may show the code to the developer. */
  get printsOnly() {
    return env.SMS_PROVIDER === 'console'
  }

  /**
   * Counts the text against today's cap and queues it. Call it with no transaction open: the counter is a single
   * statement, so a rush never waits behind a locked row or a second connection.
   * Throws 503 SMS_UNAVAILABLE when no real provider is set in production or the cap is reached.
   */
  async send(sms: Sms) {
    if (this.printsOnly && env.NODE_ENV === 'production') throw unavailable()
    await this.countToday()
    await this.jobs.add('sms.send', sms)
  }

  private async countToday() {
    const today = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10) // Addis Ababa is UTC+3
    const counted = await this.prisma.$executeRaw`
      INSERT INTO "SmsDay" ("day", "sent") VALUES (${today}::date, 1)
      ON CONFLICT ("day") DO UPDATE SET "sent" = "SmsDay"."sent" + 1 WHERE "SmsDay"."sent" < ${env.SMS_DAILY_LIMIT}`
    if (!counted) {
      this.logger.error(`SMS_DAILY_LIMIT (${env.SMS_DAILY_LIMIT}) reached for ${today}; texts are refused until tomorrow.`)
      throw unavailable()
    }
  }

  private async deliver(sms: Sms) {
    if (env.SMS_PROVIDER === 'console') return this.logger.log(`[console sms] to ${sms.phone}: ${sms.text}`)
    const token = env.AFROMESSAGE_TOKEN
    if (!token) throw new Error('AFROMESSAGE_TOKEN is not set.') // env.ts already refuses to start without it
    await sendWithAfroMessage(sms, { token, identifierId: env.AFROMESSAGE_IDENTIFIER_ID, sender: env.AFROMESSAGE_SENDER })
  }
}
