import { Injectable } from '@nestjs/common'
import { dayOf, toDay } from '../../../common/time/day'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { assertPushSize, decide, entries, pullPage, SYNC_LIMITS } from '../../../core/sync/sync'
import { SyncService } from '../../../core/sync/sync.service'
import { FOOD_SCOPE } from '../constants/food.constants'
import type { FavoritesChange, FoodChange, MealChange, PushChangesDto } from '../dto/food.dto'
import { favoritesView, foodView, mealView } from '../dto/food.view'
import { FoodRepository, type FoodData } from '../repositories/food.repository'
import { FoodFavoritesRepository } from '../repositories/food-favorites.repository'
import { type MealKey, type MealPlan, PlannedMealRepository } from '../repositories/planned-meal.repository'

const mealKey = (date: string, slot: string) => `${date}|${slot}`

/** Keeps a user's own foods, meal plan and favourites the same on all their phones, by core/sync's rules. */
@Injectable()
export class FoodSyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: SyncService,
    private readonly foods: FoodRepository,
    private readonly meals: PlannedMealRepository,
    private readonly favorites: FoodFavoritesRepository,
  ) {}

  async pull(userId: string, since: number) {
    await this.sync.assertFresh(FOOD_SCOPE, since)
    const take = SYNC_LIMITS.page + 1
    const [foods, meals, favorites] = await Promise.all([
      this.foods.changedSince(userId, since, take),
      this.meals.changedSince(userId, since, take),
      this.favorites.changedSince(userId, since),
    ])
    const { favorites: changed, ...page } = pullPage(since, {
      foods: entries(foods, foodView),
      meals: entries(meals, mealView),
      favorites: entries(favorites, favoritesView),
    })
    return { ...page, favorites: changed[0] ?? null }
  }

  async push(userId: string, changes: PushChangesDto) {
    assertPushSize(changes.foods, changes.meals, changes.favorites ? [changes.favorites] : [])
    await this.prisma.$transaction(async (tx) => {
      await this.sync.lockUser(tx, FOOD_SCOPE, userId)
      await this.applyFoods(tx, userId, changes.foods)
      await this.applyMeals(tx, userId, changes.meals)
      if (changes.favorites) await this.applyFavorites(tx, userId, changes.favorites)
    })
  }

  private async applyFoods(tx: Db, userId: string, changes: FoodChange[]) {
    if (!changes.length) return
    const stored = new Map((await this.foods.stored(tx, changes.map((change) => change.id))).map((row) => [row.id, row]))
    const created: FoodData[] = []
    for (const change of changes) {
      const action = decide(change, stored.get(change.id), userId)
      if (action === 'skip') continue
      if (change.deleted) {
        await this.foods.markDeleted(tx, change.id, change.updatedAt)
        continue
      }
      const { deleted: _, description, calories, protein, carbs, fat, prepMinutes, ...fields } = change
      const food = {
        ...fields,
        description: description ?? null,
        calories: calories ?? null,
        protein: protein ?? null,
        carbs: carbs ?? null,
        fat: fat ?? null,
        prepMinutes: prepMinutes ?? null,
      }
      if (action === 'create') created.push(food)
      else await this.foods.replace(tx, food)
    }
    if (created.length) await this.foods.create(tx, userId, created)
  }

  /** A planned slot is the day's, so planning a cleared slot again brings it back. */
  private async applyMeals(tx: Db, userId: string, changes: MealChange[]) {
    if (!changes.length) return
    const rows = await this.meals.stored(tx, userId, [...new Set(changes.map((change) => change.date))].map(toDay))
    const stored = new Map(rows.map((row) => [mealKey(dayOf(row.date), row.slot), row]))
    const created: (MealKey & MealPlan)[] = []
    for (const change of changes) {
      const action = decide(change, stored.get(mealKey(change.date, change.slot)), userId, true)
      if (action === 'skip') continue
      const key = { userId, date: toDay(change.date), slot: change.slot }
      if (change.deleted) {
        await this.meals.write(tx, key, { deleted: true, updatedAt: change.updatedAt })
        continue
      }
      const { deleted: _, date: __, slot: ___, ...plan } = change
      if (action === 'create') created.push({ ...key, ...plan })
      else await this.meals.write(tx, key, plan)
    }
    if (created.length) await this.meals.create(tx, created)
  }

  private async applyFavorites(tx: Db, userId: string, change: FavoritesChange) {
    const stored = await this.favorites.stored(tx, userId)
    if (decide({ ...change, deleted: false }, stored ? { ...stored, deletedAt: null } : undefined, userId) === 'skip') return
    await this.favorites.save(tx, userId, change)
  }
}
