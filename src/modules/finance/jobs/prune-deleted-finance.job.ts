import { Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { SyncService } from '../../../core/sync/sync.service'
import { FINANCE_SCOPE } from '../constants/finance.constants'
import { BudgetRepository } from '../repositories/budget.repository'
import { LoanRepository } from '../repositories/loan.repository'
import { LoanPaymentRepository } from '../repositories/loan-payment.repository'
import { TransactionRepository } from '../repositories/transaction.repository'

const DAY_MS = 86_400_000

/** Removes deleted money records after the retention window (see `SyncService.pruneDeleted`). */
@Injectable()
export class PruneDeletedFinanceJob implements OnModuleInit {
  private readonly logger = new Logger(PruneDeletedFinanceJob.name)

  constructor(
    private readonly jobs: JobQueue,
    private readonly sync: SyncService,
    private readonly transactions: TransactionRepository,
    private readonly loans: LoanRepository,
    private readonly payments: LoanPaymentRepository,
    private readonly budgets: BudgetRepository,
  ) {}

  onModuleInit() {
    this.jobs.every('finance.prune-deleted', DAY_MS, () => this.run())
  }

  async run() {
    // Payments before loans: removing a loan would take its deleted payments without counting their revisions.
    const top = await this.sync.pruneDeleted(FINANCE_SCOPE, [
      (tx, before) => this.payments.prune(tx, before),
      (tx, before) => this.loans.prune(tx, before),
      (tx, before) => this.transactions.prune(tx, before),
      (tx, before) => this.budgets.prune(tx, before),
    ])
    if (top !== null) this.logger.log(`Removed deleted finance records up to revision ${top}.`)
  }
}
