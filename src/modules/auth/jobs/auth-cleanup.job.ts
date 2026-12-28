import { Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { AdminInviteRepository } from '../repositories/admin-invite.repository'
import { EmailCodeRepository } from '../repositories/email-code.repository'
import { SessionRepository } from '../repositories/session.repository'

const EVERY_MS = 6 * 3_600_000
/** Ended sessions are kept a while so "signed out" stays visible in support questions, then removed. */
const KEEP_ENDED_SESSIONS_DAYS = 30

/** Removes rows nothing will read again: old emailed codes, long-ended sessions, finished invites. */
@Injectable()
export class AuthCleanupJob implements OnModuleInit {
  private readonly logger = new Logger(AuthCleanupJob.name)

  constructor(
    private readonly jobs: JobQueue,
    private readonly codes: EmailCodeRepository,
    private readonly sessions: SessionRepository,
    private readonly invites: AdminInviteRepository,
  ) {}

  onModuleInit() {
    this.jobs.every('auth.cleanup', EVERY_MS, () => this.run())
  }

  async run() {
    const [codes, sessions, invites] = await Promise.all([
      this.codes.deleteOlderThanADay(),
      this.sessions.deleteEndedBefore(KEEP_ENDED_SESSIONS_DAYS),
      this.invites.deleteFinished(),
    ])
    this.logger.log(`Removed ${codes} codes, ${sessions} sessions, ${invites} invites.`)
  }
}
