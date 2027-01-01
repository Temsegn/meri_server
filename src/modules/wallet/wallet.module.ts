import { Module } from '@nestjs/common'
import { SettingsModule } from '../settings/settings.module'
import { UsersModule } from '../users/users.module'
import { AdminPlatformController } from './controllers/admin-platform.controller'
import { AdminWithdrawalsController } from './controllers/admin-withdrawals.controller'
import { WalletController } from './controllers/wallet.controller'
import { PayoutJobs } from './jobs/payout.jobs'
import { WalletEntryRepository } from './repositories/wallet-entry.repository'
import { PlatformEntryRepository } from './repositories/platform-entry.repository'
import { WithdrawalRepository } from './repositories/withdrawal.repository'
import { AdminWithdrawalsService } from './services/admin-withdrawals.service'
import { PlatformLedger } from './services/platform-ledger.service'
import { WalletCheck } from './services/wallet-check.service'
import { WalletService } from './services/wallet.service'
import { WithdrawalsService } from './services/withdrawals.service'

@Module({
  imports: [UsersModule, SettingsModule],
  controllers: [WalletController, AdminWithdrawalsController, AdminPlatformController],
  providers: [WalletEntryRepository, WithdrawalRepository, PlatformEntryRepository, PlatformLedger, WalletService, WalletCheck, WithdrawalsService, AdminWithdrawalsService, PayoutJobs],
  exports: [WalletService, WalletCheck, PlatformLedger],
})
export class WalletModule {}
