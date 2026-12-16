import { z } from 'zod'
import type { CollectionHandler } from './collection-registry'
import { id, image, item, name, text, timestamp } from './primitives'

const KB = 1024
const owner = 'synchronization'

/**
 * App-wide records that no feature module owns yet: settings, in-app notifications and the wardrobe.
 * They get basic shape and size checks so nothing unbounded is stored.
 */
export const appCollections: CollectionHandler[] = [
  { owner, collection: 'meta', field: 'settings', keyedBy: 'field', maxBytes: 64 * KB, schema: z.record(z.unknown()) },
  { owner, collection: 'meta', field: 'favoriteQuotes', keyedBy: 'field', maxBytes: 16 * KB, schema: z.array(z.number().int().min(0)).max(1000) },
  { owner, collection: 'meta', field: 'accountCreatedAt', keyedBy: 'field', maxBytes: 1 * KB, schema: timestamp },
  {
    owner,
    collection: 'notifications',
    keyedBy: 'id',
    maxBytes: 8 * KB,
    schema: item({
      id,
      title: text(300),
      body: text(2000).optional(),
      read: z.boolean().optional(),
      type: z.enum(['habit', 'task', 'food', 'subscription', 'finance', 'system']).optional(),
    }),
  },
  {
    owner,
    collection: 'clothes',
    keyedBy: 'id',
    maxBytes: 3 * 1024 * KB,
    schema: item({
      id,
      name: name(120),
      image: image.optional(),
      category: z.enum(['Shirt', 'T-shirt', 'Sweater', 'Jacket', 'Trousers', 'Jeans', 'Shoes', 'Accessories']),
    }),
  },
  {
    owner,
    collection: 'outfitWeek',
    keyedBy: 'date',
    maxBytes: 4 * KB,
    schema: item({ items: z.record(z.enum(['top', 'bottom', 'shoes', 'layer', 'accessory']), id), reminder: z.string().nullish() }),
  },
]
