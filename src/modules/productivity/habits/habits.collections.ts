import { z } from 'zod'
import type { CollectionHandler } from '../../synchronization/handlers/collection-registry'
import { count, day, id, item, name, text, time, weekdays } from '../../synchronization/handlers/primitives'

const KB = 1024
const owner = 'habits'

export const habitSchema = item({
  id,
  name: name(200),
  description: text(2000).optional(),
  kind: z.enum(['good', 'reduce']).optional(),
  category: text(60).optional(),
  icon: text(40).optional(),
  days: weekdays.optional(),
  targetType: z.enum(['check', 'quantity', 'duration']).optional(),
  target: count(100_000).optional(),
  unit: text(40).optional(),
  reminder: time.optional(),
  startDate: day.optional(),
  // Date → amount done that day (1 for a simple check-in). Ten years of daily entries at most.
  log: z.record(day, count(100_000)).refine((log) => Object.keys(log).length <= 3700, 'Too many log entries.').optional(),
})

export const challengeSchema = item({
  id,
  title: name(200),
  duration: z.number().int().min(1).max(3650),
  startDate: day,
  habitId: id.optional(),
  completedDates: z.array(day).max(3650).optional(),
})

export type Habit = z.infer<typeof habitSchema>
export type Challenge = z.infer<typeof challengeSchema>

export const habitsCollections: CollectionHandler[] = [
  { owner, collection: 'habits', keyedBy: 'id', maxBytes: 128 * KB, schema: habitSchema },
  { owner, collection: 'challenges', keyedBy: 'id', maxBytes: 64 * KB, schema: challengeSchema },
]
