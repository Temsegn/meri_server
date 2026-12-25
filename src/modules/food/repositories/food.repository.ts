import { Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { deleteTombstones } from '../../../core/sync/sync.service'

const fields = {
  id: true,
  name: true,
  description: true,
  calories: true,
  protein: true,
  carbs: true,
  fat: true,
  prepMinutes: true,
  slots: true,
  updatedAt: true,
  revision: true,
  deletedAt: true,
} as const

export type FoodData = Omit<Prisma.FoodUncheckedCreateInput, 'userId' | 'revision' | 'deletedAt'>

/** The only code that touches the Food table. */
@Injectable()
export class FoodRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Whatever exists under these ids, whoever owns it: the caller decides, and never reveals someone else's. */
  stored(db: Db, ids: string[]) {
    return db.food.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true, updatedAt: true, deletedAt: true } })
  }

  async create(db: Db, userId: string, rows: FoodData[]) {
    await db.food.createMany({ data: rows.map((row) => ({ ...row, userId })) })
  }

  async replace(db: Db, { id, ...data }: FoodData) {
    await db.food.update({ where: { id }, data })
  }

  async markDeleted(db: Db, id: string, updatedAt: Date) {
    await db.food.update({ where: { id }, data: { updatedAt, deletedAt: new Date() } })
  }

  changedSince(userId: string, since: number, take: number) {
    return this.prisma.food.findMany({ where: { userId, revision: { gt: since } }, orderBy: { revision: 'asc' }, take, select: fields })
  }

  prune(db: Db, before: Date) {
    return deleteTombstones(db, 'Food', before)
  }
}
