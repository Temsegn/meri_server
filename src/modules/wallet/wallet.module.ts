import { Module } from '@nestjs/common'
import { WalletController } from './controllers/wallet.controller'
import { WalletEntryRepository } from './repositories/wallet-entry.repository'
import { WalletService } from './services/wallet.service'

@Module({ controllers: [WalletController], providers: [WalletEntryRepository, WalletService], exports: [WalletService] })
export class WalletModule {}
