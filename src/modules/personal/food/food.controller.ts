import { Controller, Get, Query } from '@nestjs/common'
import { CurrentUser, type AuthUser } from '../../../common/decorators/auth.decorators'
import { dateRangeQuery, inRange, type DateRange } from '../../../common/dto/date-range.dto'
import { ZodPipe } from '../../../common/pipes/zod.pipe'
import { SyncService } from '../../synchronization/sync/sync.service'
import type { DayMeals, Food } from './food.collections'

@Controller('food')
export class FoodController {
  constructor(private readonly sync: SyncService) {}

  /** The food list, without photos (they're large). */
  @Get('foods')
  async foods(@CurrentUser() user: AuthUser) {
    const foods = await this.sync.live<Food>(user.userId, 'foods')
    return { items: foods.map(({ data: { image, ...food } }) => ({ ...food, hasImage: !!image })) }
  }

  /** Planned meals per day, with food names, plus glasses of water. */
  @Get('plan')
  async plan(@CurrentUser() user: AuthUser, @Query(new ZodPipe(dateRangeQuery)) range: DateRange) {
    const [days, foods, water] = await Promise.all([
      this.sync.live<DayMeals>(user.userId, 'mealPlan'),
      this.sync.live<Food>(user.userId, 'foods'),
      this.sync.live<number>(user.userId, 'water'),
    ])
    const foodName = new Map(foods.map((f) => [f.data.id, f.data.name]))
    const glasses = new Map(water.map((w) => [w.key, w.data]))
    const dates = [...new Set([...days.map((d) => d.key), ...water.map((w) => w.key)])].filter((d) => inRange(d, range)).sort()
    const mealsOn = new Map(days.map((d) => [d.key, d.data]))
    return {
      days: dates.map((date) => ({
        date,
        water: glasses.get(date) ?? 0,
        meals: Object.entries(mealsOn.get(date) ?? {}).map(([slot, meal]) => ({ slot, ...meal, food: foodName.get(meal.foodId) ?? null })),
      })),
    }
  }
}
