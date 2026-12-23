import { Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { ChapaService } from '../../../core/chapa/chapa.service'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { RECHECK_AFTER_MINUTES, RECHECK_BATCH, RECHECK_EVERY_MS } from '../constants/payments.constants'
import { PaymentRepository } from '../repositories/payment.repository'
import { PaymentsService } from '../services/payments.service'

/**
 * Confirms payments nobody asked about: the webhook was lost and the app closed before checking. Without it, a user
 * who paid could wait for Premium for ever. One payment failing to check never stops the others.
 */
@Injectable()
export class RecheckPaymentsJob implements OnModuleInit {
  private readonly logger = new Logger(RecheckPaymentsJob.name)

  constructor(
    private readonly jobs: JobQueue,
    private readonly chapa: ChapaService,
    private readonly payments: PaymentRepository,
    private readonly service: PaymentsService,
  ) {}

  onModuleInit() {
    if (this.chapa.configured) this.jobs.every('payments.recheck', RECHECK_EVERY_MS, () => this.run())
  }

  async run() {
    const ids = await this.payments.pendingBefore(new Date(Date.now() - RECHECK_AFTER_MINUTES * 60_000), RECHECK_BATCH)
    for (const id of ids) {
      await this.service.confirm(id).catch((error: Error) => this.logger.warn(`Couldn't check payment ${id}: ${error.message}`))
    }
  }
}
