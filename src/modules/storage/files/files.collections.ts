import type { CollectionHandler } from '../../synchronization/handlers/collection-registry'
import { count, id, item, name, text, timestamp } from '../../synchronization/handlers/primitives'

/** File details from the app's Files page; the bytes themselves sync as blobs (/sync/blobs). */
export const storedFileSchema = item({
  id,
  name: name(255),
  type: text(120),
  size: count(100 * 1024 * 1024),
  folder: text(120),
  createdAt: timestamp,
})

export const filesCollections: CollectionHandler[] = [{ owner: 'storage', collection: 'files', keyedBy: 'id', maxBytes: 4 * 1024, schema: storedFileSchema }]
