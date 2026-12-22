import { HttpStatus, Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import { env } from '../config/env'
import { PrismaService } from '../database/prisma.service'
import { AppError } from '../http/app-error'
import { JobQueue } from '../queue/job-queue.service'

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

  /** Queues a text inside the caller's transaction. Throws 503 SMS_UNAVAILABLE when no provider is set or the cap is reached. */
  async send(tx: Prisma.TransactionClient, sms: Sms) {
    if (env.SMS_PROVIDER === 'console' && env.NODE_ENV === 'production') throw unavailable()
    await this.countToday()
    await this.jobs.add('sms.send', sms, { tx })
  }

  /**
   * Counted outside the caller's transaction, so a rush doesn't queue behind one locked counter row.
   * If the caller's change is later rolled back, the count is one too high, which is fine for a budget cap.
   */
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

  private async deliver({ phone, text }: Sms) {
    this.logger.log(`[console sms] to ${phone}: ${text}`)
  }
}
