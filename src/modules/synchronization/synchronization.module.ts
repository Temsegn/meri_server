import { Global, Module, type OnModuleInit } from '@nestjs/common'
import { appCollections } from './handlers/app-collections'
import { CollectionRegistry } from './handlers/collection-registry'
import { SyncController } from './sync/sync.controller'
import { SyncService } from './sync/sync.service'

/**
 * Offline-first sync engine. Feature modules plug in by registering their collections
 * with CollectionRegistry and read their data through SyncService.live().
 */
@Global()
@Module({
  controllers: [SyncController],
  providers: [SyncService, CollectionRegistry],
  exports: [SyncService, CollectionRegistry],
})
export class SynchronizationModule implements OnModuleInit {
  constructor(private readonly registry: CollectionRegistry) {}

  onModuleInit() {
    this.registry.register(...appCollections)
  }
}
