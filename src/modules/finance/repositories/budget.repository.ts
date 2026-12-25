import { Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { deleteTombstones } from '../../../core/sync/sync.service'

const fields = { id: true, category: true, amount: true, month: true, type: true, updatedAt: true, revision: true, deletedAt: true } as const

export type BudgetData = Omit<Prisma.BudgetUncheckedCreateInput, 'userId' | 'revision' | 'deletedAt'>

/** The only code that touches the Budget table. */
@Injectable()
export class BudgetRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Whatever exists under these ids, whoever owns it: the caller decides, and never reveals someone else's. */
  stored(db: Db, ids: string[]) {
    return db.budget.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true, updatedAt: true, deletedAt: true } })
  }

  async create(db: Db, userId: string, rows: BudgetData[]) {
    await db.budget.createMany({ data: rows.map((row) => ({ ...row, userId })) })
  }

  async replace(db: Db, { id, ...data }: BudgetData) {
    await db.budget.update({ where: { id }, data })
  }

  async markDeleted(db: Db, id: string, updatedAt: Date) {
    await db.budget.update({ where: { id }, data: { updatedAt, deletedAt: new Date() } })
  }

  changedSince(userId: string, since: number, take: number) {
    return this.prisma.budget.findMany({ where: { userId, revision: { gt: since } }, orderBy: { revision: 'asc' }, take, select: fields })
  }

  prune(db: Db, before: Date) {
    return deleteTombstones(db, 'Budget', before)
  }
}
