import { Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { deleteTombstones } from '../../../core/sync/sync.service'

export const habitFields = {
  id: true,
  name: true,
  description: true,
  kind: true,
  category: true,
  icon: true,
  days: true,
  targetType: true,
  target: true,
  unit: true,
  reminder: true,
  startDate: true,
  updatedAt: true,
  revision: true,
  deletedAt: true,
} as const

export type HabitData = Omit<Prisma.HabitUncheckedCreateInput, 'userId' | 'revision' | 'deletedAt'>

/** The only code that touches the Habit table. */
@Injectable()
export class HabitRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Whatever exists under these ids, whoever owns it: the caller decides, and never reveals someone else's. */
  stored(db: Db, ids: string[]) {
    return db.habit.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true, updatedAt: true, deletedAt: true } })
  }

  /** The user's habits among these ids; `live` leaves out deleted ones. */
  async ownIds(db: Db, userId: string, ids: string[], live: boolean) {
    const rows = await db.habit.findMany({ where: { id: { in: ids }, userId, ...(live ? { deletedAt: null } : {}) }, select: { id: true } })
    return new Set(rows.map((row) => row.id))
  }

  async create(db: Db, userId: string, habits: HabitData[]) {
    await db.habit.createMany({ data: habits.map((habit) => ({ ...habit, userId })) })
  }

  async replace(db: Db, { id, ...data }: HabitData) {
    await db.habit.update({ where: { id }, data })
  }

  async markDeleted(db: Db, id: string, updatedAt: Date) {
    await db.habit.update({ where: { id }, data: { updatedAt, deletedAt: new Date() } })
  }

  changedSince(userId: string, since: number, take: number) {
    return this.prisma.habit.findMany({ where: { userId, revision: { gt: since } }, orderBy: { revision: 'asc' }, take, select: habitFields })
  }

  prune(db: Db, before: Date) {
    return deleteTombstones(db, 'Habit', before)
  }
}
