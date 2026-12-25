import { Injectable } from '@nestjs/common'
import type { MealSlot } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { deleteTombstones } from '../../../core/sync/sync.service'

const fields = { date: true, slot: true, foodId: true, time: true, eaten: true, reminder: true, updatedAt: true, revision: true, deletedAt: true } as const

export type MealKey = { userId: string; date: Date; slot: MealSlot }
export type MealPlan = { foodId: string; time: string; eaten: boolean; reminder: boolean; updatedAt: Date }

/** The only code that touches the PlannedMeal table. Every query is the caller's own: the key starts with userId. */
@Injectable()
export class PlannedMealRepository {
  constructor(private readonly prisma: PrismaService) {}

  stored(db: Db, userId: string, dates: Date[]) {
    return db.plannedMeal.findMany({ where: { userId, date: { in: dates } }, select: { date: true, slot: true, userId: true, updatedAt: true, deletedAt: true } })
  }

  async create(db: Db, meals: (MealKey & MealPlan)[]) {
    await db.plannedMeal.createMany({ data: meals })
  }

  async write(db: Db, key: MealKey, change: MealPlan | { deleted: true; updatedAt: Date }) {
    const data = 'deleted' in change ? { updatedAt: change.updatedAt, deletedAt: new Date() } : { ...change, deletedAt: null }
    await db.plannedMeal.update({ where: { userId_date_slot: key }, data })
  }

  changedSince(userId: string, since: number, take: number) {
    return this.prisma.plannedMeal.findMany({ where: { userId, revision: { gt: since } }, orderBy: { revision: 'asc' }, take, select: fields })
  }

  prune(db: Db, before: Date) {
    return deleteTombstones(db, 'PlannedMeal', before)
  }
}
