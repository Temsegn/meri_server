import { Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { deleteTombstones } from '../../../core/sync/sync.service'

const fields = { id: true, type: true, amount: true, category: true, date: true, description: true, note: true, method: true, updatedAt: true, revision: true, deletedAt: true } as const

export type TransactionData = Omit<Prisma.TransactionUncheckedCreateInput, 'userId' | 'revision' | 'deletedAt'>

/** The only code that touches the Transaction table. */
@Injectable()
export class TransactionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Whatever exists under these ids, whoever owns it: the caller decides, and never reveals someone else's. */
  stored(db: Db, ids: string[]) {
    return db.transaction.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true, updatedAt: true, deletedAt: true } })
  }

  async create(db: Db, userId: string, rows: TransactionData[]) {
    await db.transaction.createMany({ data: rows.map((row) => ({ ...row, userId })) })
  }

  async replace(db: Db, { id, ...data }: TransactionData) {
    await db.transaction.update({ where: { id }, data })
  }

  async markDeleted(db: Db, id: string, updatedAt: Date) {
    await db.transaction.update({ where: { id }, data: { updatedAt, deletedAt: new Date() } })
  }

  changedSince(userId: string, since: number, take: number) {
    return this.prisma.transaction.findMany({ where: { userId, revision: { gt: since } }, orderBy: { revision: 'asc' }, take, select: fields })
  }

  prune(db: Db, before: Date) {
    return deleteTombstones(db, 'Transaction', before)
  }
}
