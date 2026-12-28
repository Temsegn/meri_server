import { HttpStatus, Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { createTransport } from 'nodemailer'
import { env } from '../config/env'
import { PrismaService } from '../database/prisma.service'
import { AppError } from '../http/app-error'
import { JobQueue } from '../queue/job-queue.service'

type Mail = { to: string; subject: string; text: string }

const unavailable = () => new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'MAIL_UNAVAILABLE', 'We can’t send email right now. Please try again later.')

/**
 * Email goes through the job queue: the request answers at once, and a mail server hiccup is retried.
 * A daily cap protects the provider's quota and our sender reputation from a flood of sign-up codes.
 */
@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger(MailService.name)
  private readonly transport = env.SMTP_URL ? createTransport(env.SMTP_URL) : null

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobQueue,
  ) {}

  onModuleInit() {
    this.jobs.handle<Mail>('mail.send', (mail) => this.deliver(mail), { maxAttempts: 5 })
  }

  /** True when emails are only printed (no SMTP_URL, development), so a caller may show the link to the developer. */
  get printsOnly() {
    return !this.transport
  }

  /**
   * Counts the email against today's cap and queues it. Printed emails cost nothing, so they aren't counted.
   * Throws 503 MAIL_UNAVAILABLE in production without SMTP_URL, or when the cap is reached.
   */
  async send(mail: Mail) {
    if (this.printsOnly && env.NODE_ENV === 'production') throw unavailable()
    if (!this.printsOnly) await this.countToday()
    await this.jobs.add('mail.send', mail)
  }

  /** One statement, so a rush never waits behind a locked row. */
  private async countToday() {
    const today = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10) // Addis Ababa is UTC+3
    const counted = await this.prisma.$executeRaw`
      INSERT INTO "MailDay" ("day", "sent") VALUES (${today}::date, 1)
      ON CONFLICT ("day") DO UPDATE SET "sent" = "MailDay"."sent" + 1 WHERE "MailDay"."sent" < ${env.MAIL_DAILY_LIMIT}`
    if (!counted) {
      this.logger.error(`MAIL_DAILY_LIMIT (${env.MAIL_DAILY_LIMIT}) reached for ${today}; emails are refused until tomorrow.`)
      throw unavailable()
    }
  }

  private async deliver(mail: Mail) {
    if (!this.transport) {
      this.logger.log(`[console mail] to ${mail.to}: ${mail.subject}\n${mail.text}`)
      return
    }
    await this.transport.sendMail({ from: env.MAIL_FROM, ...mail })
  }
}
