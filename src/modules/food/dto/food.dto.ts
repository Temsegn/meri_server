import { z } from 'zod'
import { clockTimeSchema, daySchema } from '../../../common/time/day'
import { idSchema } from '../../../common/validation/id'
import { changedAtSchema, changeList, deletionFields, distinct } from '../../../core/sync/sync'
import { MAX_FAVORITES } from '../constants/food.constants'

const slot = z.enum(['breakfast', 'lunch', 'dinner', 'snack', 'drink'])
const amount = (max: number) => z.number().int().min(0).max(max).optional()
/** A built-in catalog id ("f-shiro") or the id of one of the user's own foods. */
const foodRef = z.string().regex(/^[a-z0-9-]{1,60}$/, 'Unknown food.')

/** The phone sends the whole food on every change; a field left out is cleared. */
const foodChange = z.discriminatedUnion('deleted', [
  z.object({ id: idSchema, ...deletionFields }).strict(),
  z
    .object({
      id: idSchema,
      deleted: z.literal(false),
      updatedAt: changedAtSchema,
      name: z.string().trim().min(1).max(80),
      description: z.string().trim().min(1).max(500).optional(),
      calories: amount(10_000),
      protein: amount(1_000),
      carbs: amount(1_000),
      fat: amount(1_000),
      prepMinutes: amount(1_440),
      slots: z
        .array(slot)
        .min(1)
        .refine((slots) => distinct(slots, String), 'List each meal once.'),
    })
    .strict(),
])

const mealKey = { date: daySchema, slot }
const mealChange = z.discriminatedUnion('deleted', [
  z.object({ ...mealKey, ...deletionFields }).strict(),
  z
    .object({ ...mealKey, deleted: z.literal(false), updatedAt: changedAtSchema, foodId: foodRef, time: clockTimeSchema, eaten: z.boolean(), reminder: z.boolean() })
    .strict(),
])

const favoritesChange = z
  .object({
    updatedAt: changedAtSchema,
    foodIds: z
      .array(foodRef)
      .max(MAX_FAVORITES)
      .refine((ids) => distinct(ids, String), 'List each food once.'),
  })
  .strict()

export const pushChangesSchema = z
  .object({
    foods: changeList(foodChange, (change) => change.id, 'food'),
    meals: changeList(mealChange, (change) => `${change.date}|${change.slot}`, 'day and meal'),
    favorites: favoritesChange.optional(),
  })
  .strict()

export type PushChangesDto = z.infer<typeof pushChangesSchema>
export type FoodChange = PushChangesDto['foods'][number]
export type MealChange = PushChangesDto['meals'][number]
export type FavoritesChange = NonNullable<PushChangesDto['favorites']>
