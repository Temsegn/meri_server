import { z } from 'zod'
import type { CollectionHandler } from '../../synchronization/handlers/collection-registry'
import { id, item, text, timestamp } from '../../synchronization/handlers/primitives'

export const noteSchema = item({
  id,
  title: text(500),
  content: text(200_000),
  category: text(60).optional(),
  pinned: z.boolean().optional(),
  favorite: z.boolean().optional(),
  folder: text(120).optional(),
  tags: z.array(text(60)).max(50).optional(),
  checklist: z.array(item({ id, text: text(2000), done: z.boolean() })).max(500).optional(),
  createdAt: timestamp.optional(),
  updatedAt: timestamp.optional(),
})
export type Note = z.infer<typeof noteSchema>

export const notesCollections: CollectionHandler[] = [{ owner: 'notes', collection: 'notes', keyedBy: 'id', maxBytes: 512 * 1024, schema: noteSchema }]
