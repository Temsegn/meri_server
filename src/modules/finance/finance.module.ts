import { Module } from '@nestjs/common'
import { FinanceController } from './controllers/finance.controller'
import { PruneDeletedFinanceJob } from './jobs/prune-deleted-finance.job'
import { BudgetRepository } from './repositories/budget.repository'
import { FinanceCategoriesRepository } from './repositories/finance-categories.repository'
import { LoanRepository } from './repositories/loan.repository'
import { LoanPaymentRepository } from './repositories/loan-payment.repository'
import { TransactionRepository } from './repositories/transaction.repository'
import { FinanceSyncService } from './services/finance-sync.service'

@Module({
  controllers: [FinanceController],
  providers: [
    TransactionRepository,
    LoanRepository,
    LoanPaymentRepository,
    BudgetRepository,
    FinanceCategoriesRepository,
    FinanceSyncService,
    PruneDeletedFinanceJob,
  ],
})
export class FinanceModule {}
