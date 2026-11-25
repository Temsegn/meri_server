import { Injectable, Logger } from '@nestjs/common'
import nodemailer, { type Transporter } from 'nodemailer'
import { env } from '../config/env'

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name)
  private readonly transport: Transporter | null = this.createTransport()

  /** A bad SMTP_URL disables email (with a log line) instead of crashing the API. */
  private createTransport(): Transporter | null {
    if (!env.SMTP_URL) return null
    if (!/^smtps?:\/\//.test(env.SMTP_URL)) {
      this.logger.error('SMTP_URL must start with smtp:// or smtps:// — email is disabled until it is fixed.')
      return null
    }
    try {
      // Fail fast instead of nodemailer's 2-minute defaults, so a user waiting for a code gets an answer.
      return nodemailer.createTransport({ url: env.SMTP_URL, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 } as never)
    } catch (error) {
      this.logger.error(`SMTP_URL is invalid (${(error as Error).message}) — email is disabled until it is fixed.`)
      return null
    }
  }

  get enabled() {
    return this.transport !== null
  }

  /**
   * Sends one email. Returns false (and logs) on failure instead of throwing.
   * `footer` replaces the default sign-off link (null = no link); `html` adds a formatted version.
   */
  async send(to: string, subject: string, text: string, options: { html?: string; footer?: string | null } = {}): Promise<boolean> {
    if (!this.transport) {
      this.logger.log(`[email disabled] to=${to} subject="${subject}"`)
      return false
    }
    const footer = options.footer === undefined ? `— MeriBoost\n${env.CLIENT_URL}/my-promotions` : options.footer
    try {
      await this.transport.sendMail({
        from: env.MAIL_FROM,
        to,
        subject,
        text: footer ? `${text}\n\n${footer}` : text,
        ...(options.html ? { html: options.html } : {}),
      })
      return true
    } catch (error) {
      this.logger.error(`Email to ${to} failed: ${(error as Error).message}`)
      return false
    }
  }
}
