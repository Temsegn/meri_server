import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

/** The only code that touches the FinanceCategories table: one row per user, keyed by userId. */
@Injectable()
export class FinanceCategoriesRepository {
  constructor(private readonly prisma: PrismaService) {}

  stored(db: Db, userId: string) {
    return db.financeCategories.findUnique({ where: { userId }, select: { userId: true, updatedAt: true } })
  }

  async save(db: Db, userId: string, data: { income: string[]; expense: string[]; updatedAt: Date }) {
    await db.financeCategories.upsert({ where: { userId }, create: { userId, ...data }, update: data })
  }

  changedSince(userId: string, since: number) {
    return this.prisma.financeCategories.findMany({
      where: { userId, revision: { gt: since } },
      select: { income: true, expense: true, updatedAt: true, revision: true },
    })
  }
}
