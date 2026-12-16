import { Module, type OnModuleInit } from '@nestjs/common'
import { CollectionRegistry } from '../synchronization/handlers/collection-registry'
import { ContactsController } from './contacts/contacts.controller'
import { contactsCollections } from './contacts/contacts.collections'
import { PersonalFinanceController } from './finance/finance.controller'
import { financeCollections } from './finance/finance.collections'
import { PersonalFinanceService } from './finance/finance.service'
import { FoodController } from './food/food.controller'
import { foodCollections } from './food/food.collections'
import { MemoryController } from './memory/memory.controller'
import { memoryCollections } from './memory/memory.collections'
import { VaultController } from './vault/vault.controller'
import { vaultCollections } from './vault/vault.collections'

/** The user's personal records: money, food, Meri's memory, the password vault and contacts. */
@Module({
  controllers: [PersonalFinanceController, FoodController, MemoryController, VaultController, ContactsController],
  providers: [PersonalFinanceService],
})
export class PersonalModule implements OnModuleInit {
  constructor(private readonly registry: CollectionRegistry) {}

  onModuleInit() {
    this.registry.register(...financeCollections, ...foodCollections, ...memoryCollections, ...vaultCollections, ...contactsCollections)
  }
}
