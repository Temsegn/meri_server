import { Injectable, type OnModuleInit } from '@nestjs/common'
import { EventBus } from '../../../core/queue/event-bus.service'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { PayoutReported } from '../../payments/events/payout-reported.event'
import { SEND_PAYOUT_JOB, type SendPayoutJob } from '../constants/wallet.constants'
import { WithdrawalsService } from '../services/withdrawals.service'

const RECHECK_MS = 10 * 60_000

/** Sends each withdrawal once, and asks Chapa about unsettled ones every 10 minutes or when its webhook mentions one. */
@Injectable()
export class PayoutJobs implements OnModuleInit {
  constructor(
    private readonly jobs: JobQueue,
    private readonly events: EventBus,
    private readonly withdrawals: WithdrawalsService,
  ) {}

  onModuleInit() {
    this.jobs.handle<SendPayoutJob>(SEND_PAYOUT_JOB, (job) => this.withdrawals.send(job))
    this.jobs.every('wallet.recheck-payouts', RECHECK_MS, () => this.withdrawals.recheck())
    this.events.subscribe(PayoutReported, 'wallet.recheck-payout', ({ reference }) => this.withdrawals.recheck(reference))
  }
}
