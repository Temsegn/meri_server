import { Module } from '@nestjs/common'
import { VaultController } from './controllers/vault.controller'
import { VaultRepository } from './repositories/vault.repository'
import { VaultSyncService } from './services/vault-sync.service'

@Module({ controllers: [VaultController], providers: [VaultRepository, VaultSyncService] })
export class VaultModule {}
