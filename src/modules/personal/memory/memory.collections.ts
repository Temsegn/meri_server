import { z } from 'zod'
import type { CollectionHandler } from '../../synchronization/handlers/collection-registry'
import { id, item, name, timestamp } from '../../synchronization/handlers/primitives'

export const memoryCategories = ['about', 'work', 'food', 'health', 'habits', 'goals', 'people', 'other'] as const

/** One fact Meri knows about the user (Meri's memory). Sent with every assistant request. */
export const memorySchema = item({
  id,
  text: name(500),
  category: z.enum(memoryCategories),
  source: z.enum(['user', 'meri']),
  createdAt: timestamp.optional(),
  updatedAt: timestamp.optional(),
})
export type MemoryFact = z.infer<typeof memorySchema>

export const memoryCollections: CollectionHandler[] = [{ owner: 'memory', collection: 'memories', keyedBy: 'id', maxBytes: 4 * 1024, schema: memorySchema }]
