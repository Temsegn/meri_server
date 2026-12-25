import { dayOf } from '../../../common/time/day'

type Synced = { updatedAt: Date; deletedAt: Date | null; revision: bigint }

type FoodRow = Synced & {
  id: string
  name: string
  description: string | null
  calories: number | null
  protein: number | null
  carbs: number | null
  fat: number | null
  prepMinutes: number | null
  slots: string[]
}
type MealRow = Synced & { date: Date; slot: string; foodId: string; time: string; eaten: boolean; reminder: boolean }

/** A deleted record leaves the server as its key only. */
export function foodView({ deletedAt, updatedAt, revision: _, ...food }: FoodRow) {
  if (deletedAt) return { id: food.id, deleted: true, updatedAt }
  return { ...food, updatedAt, deleted: false }
}

export function mealView({ deletedAt, updatedAt, revision: _, date, ...meal }: MealRow) {
  if (deletedAt) return { date: dayOf(date), slot: meal.slot, deleted: true, updatedAt }
  return { ...meal, date: dayOf(date), updatedAt, deleted: false }
}

export const favoritesView = ({ foodIds, updatedAt }: { foodIds: string[]; updatedAt: Date; revision: bigint }) => ({ foodIds, updatedAt })
