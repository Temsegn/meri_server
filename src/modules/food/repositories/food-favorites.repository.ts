import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

/** The only code that touches the FoodFavorites table: one row per user, keyed by userId. */
@Injectable()
export class FoodFavoritesRepository {
  constructor(private readonly prisma: PrismaService) {}

  stored(db: Db, userId: string) {
    return db.foodFavorites.findUnique({ where: { userId }, select: { userId: true, updatedAt: true } })
  }

  async save(db: Db, userId: string, data: { foodIds: string[]; updatedAt: Date }) {
    await db.foodFavorites.upsert({ where: { userId }, create: { userId, ...data }, update: data })
  }

  changedSince(userId: string, since: number) {
    return this.prisma.foodFavorites.findMany({ where: { userId, revision: { gt: since } }, select: { foodIds: true, updatedAt: true, revision: true } })
  }
}
