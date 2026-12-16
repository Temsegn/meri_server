import { Controller, Get } from '@nestjs/common'
import { CurrentUser, type AuthUser } from '../../../common/decorators/auth.decorators'
import { SyncService } from '../../synchronization/sync/sync.service'
import type { Challenge, Habit } from './habits.collections'

@Controller('habits')
export class HabitsController {
  constructor(private readonly sync: SyncService) {}

  /** The user's habits and challenges, with each habit's current streak (days in a row up to today). */
  @Get()
  async list(@CurrentUser() user: AuthUser) {
    const [habits, challenges] = await Promise.all([this.sync.live<Habit>(user.userId, 'habits'), this.sync.live<Challenge>(user.userId, 'challenges')])
    return {
      habits: habits.map(({ data }) => ({ ...data, streak: streakOf(data) })),
      challenges: challenges.map((c) => c.data),
    }
  }
}

/** Consecutive logged days ending today (or yesterday, if today isn't logged yet). */
export function streakOf(habit: Pick<Habit, 'log'>, today = new Date()): number {
  const log = habit.log ?? {}
  const dayOf = (d: Date) => d.toISOString().slice(0, 10)
  const cursor = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()))
  if (!(log[dayOf(cursor)] > 0)) cursor.setUTCDate(cursor.getUTCDate() - 1)
  let streak = 0
  while (log[dayOf(cursor)] > 0) {
    streak++
    cursor.setUTCDate(cursor.getUTCDate() - 1)
  }
  return streak
}
