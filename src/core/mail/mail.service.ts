import { HttpStatus, Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { createTransport } from 'nodemailer'
import { env } from '../config/env'
import { AppError } from '../http/app-error'
import { JobQueue } from '../queue/job-queue.service'

type Mail = { to: string; subject: string; text: string }

/** Email goes through the job queue: the request answers at once, and a mail server hiccup is retried. */
@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger(MailService.name)
  private readonly transport = env.SMTP_URL ? createTransport(env.SMTP_URL) : null

  constructor(private readonly jobs: JobQueue) {}

  onModuleInit() {
    this.jobs.handle<Mail>('mail.send', (mail) => this.deliver(mail), { maxAttempts: 5 })
  }

  /** True when emails are only printed (no SMTP_URL, development), so a caller may show the link to the developer. */
  get printsOnly() {
    return !this.transport
  }

  /** Queues an email. Throws 503 MAIL_UNAVAILABLE in production without SMTP_URL. */
  async send(mail: Mail) {
    if (this.printsOnly && env.NODE_ENV === 'production') {
      throw new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'MAIL_UNAVAILABLE', 'We can’t send email right now. Please try again later.')
    }
    await this.jobs.add('mail.send', mail)
  }

  private async deliver(mail: Mail) {
    if (!this.transport) {
      this.logger.log(`[console mail] to ${mail.to}: ${mail.subject}\n${mail.text}`)
      return
    }
    await this.transport.sendMail({ from: env.MAIL_FROM, ...mail })
  }
}
