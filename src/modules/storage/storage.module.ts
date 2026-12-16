import { Module, type OnModuleInit } from '@nestjs/common'
import { CollectionRegistry } from '../synchronization/handlers/collection-registry'
import { FilesController } from './files/files.controller'
import { filesCollections } from './files/files.collections'

/** Uploaded files: payment receipts, and the metadata of files kept in the app's Files page. */
@Module({ controllers: [FilesController] })
export class StorageModule implements OnModuleInit {
  constructor(private readonly registry: CollectionRegistry) {}

  onModuleInit() {
    this.registry.register(...filesCollections)
  }
}
