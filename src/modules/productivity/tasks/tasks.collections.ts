import { z } from 'zod'
import type { CollectionHandler } from '../../synchronization/handlers/collection-registry'
import { day, id, item, name, text, time } from '../../synchronization/handlers/primitives'

export const taskSchema = item({
  id,
  title: name(300),
  date: day,
  time: time.optional(),
  // The app parses these strictly: an unknown value would crash every device that pulls it.
  priority: z.enum(['high', 'medium', 'low']).optional(),
  category: text(60).optional(),
  description: text(5000).optional(),
  reminder: z.boolean().optional(),
  important: z.boolean().optional(),
  done: z.boolean().optional(),
})
export type Task = z.infer<typeof taskSchema>

export const tasksCollections: CollectionHandler[] = [{ owner: 'tasks', collection: 'tasks', keyedBy: 'id', maxBytes: 16 * 1024, schema: taskSchema }]
