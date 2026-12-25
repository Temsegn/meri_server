import { Module } from '@nestjs/common'
import { AdminWithdrawalsController } from './controllers/admin-withdrawals.controller'
import { WalletController } from './controllers/wallet.controller'
import { PayoutJobs } from './jobs/payout.jobs'
import { WalletEntryRepository } from './repositories/wallet-entry.repository'
import { WithdrawalRepository } from './repositories/withdrawal.repository'
import { AdminWithdrawalsService } from './services/admin-withdrawals.service'
import { WalletService } from './services/wallet.service'
import { WithdrawalsService } from './services/withdrawals.service'

@Module({
  controllers: [WalletController, AdminWithdrawalsController],
  providers: [WalletEntryRepository, WithdrawalRepository, WalletService, WithdrawalsService, AdminWithdrawalsService, PayoutJobs],
  exports: [WalletService],
})
export class WalletModule {}
