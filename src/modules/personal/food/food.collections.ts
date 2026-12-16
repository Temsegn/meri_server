import { z } from 'zod'
import type { CollectionHandler } from '../../synchronization/handlers/collection-registry'
import { count, id, image, item, name, text, time } from '../../synchronization/handlers/primitives'

const KB = 1024
const owner = 'food'
export const mealSlot = z.enum(['breakfast', 'lunch', 'dinner', 'snack', 'drink'])

export const foodSchema = item({
  id,
  name: name(120),
  description: text(2000).optional(),
  image: image.optional(),
  calories: count(20_000).optional(),
  protein: count(2_000).optional(),
  carbs: count(2_000).optional(),
  fat: count(2_000).optional(),
  prepMinutes: count(1_440).optional(),
  slots: z.array(mealSlot).max(5).optional(),
  favorite: z.boolean().optional(),
  custom: z.boolean().optional(),
})

/** One day of the meal plan: slot → planned meal. */
export const dayMealsSchema = z.record(mealSlot, item({ foodId: id, time: time.optional(), eaten: z.boolean().optional(), reminder: z.boolean().optional() }))

export type Food = z.infer<typeof foodSchema>
export type DayMeals = z.infer<typeof dayMealsSchema>

export const foodCollections: CollectionHandler[] = [
  // Food photos are embedded as resized data URLs.
  { owner, collection: 'foods', keyedBy: 'id', maxBytes: 3 * 1024 * KB, schema: foodSchema },
  { owner, collection: 'mealPlan', keyedBy: 'date', maxBytes: 4 * KB, schema: dayMealsSchema },
  { owner, collection: 'water', keyedBy: 'date', maxBytes: 64, schema: count(100) },
]
