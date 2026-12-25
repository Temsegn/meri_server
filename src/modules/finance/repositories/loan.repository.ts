import { Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { deleteTombstones } from '../../../core/sync/sync.service'

const fields = { id: true, direction: true, person: true, contact: true, amount: true, date: true, dueDate: true, method: true, note: true, updatedAt: true, revision: true, deletedAt: true } as const

export type LoanData = Omit<Prisma.LoanUncheckedCreateInput, 'userId' | 'revision' | 'deletedAt'>

/** The only code that touches the Loan table. */
@Injectable()
export class LoanRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Whatever exists under these ids, whoever owns it: the caller decides, and never reveals someone else's. */
  stored(db: Db, ids: string[]) {
    return db.loan.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true, updatedAt: true, deletedAt: true } })
  }

  async create(db: Db, userId: string, rows: LoanData[]) {
    await db.loan.createMany({ data: rows.map((row) => ({ ...row, userId })) })
  }

  async replace(db: Db, { id, ...data }: LoanData) {
    await db.loan.update({ where: { id }, data })
  }

  /** The user's loans among these ids that aren't deleted. */
  async liveIds(db: Db, userId: string, ids: string[]) {
    const rows = await db.loan.findMany({ where: { id: { in: ids }, userId, deletedAt: null }, select: { id: true } })
    return new Set(rows.map((row) => row.id))
  }

  async markDeleted(db: Db, id: string, updatedAt: Date) {
    await db.loan.update({ where: { id }, data: { updatedAt, deletedAt: new Date() } })
  }

  changedSince(userId: string, since: number, take: number) {
    return this.prisma.loan.findMany({ where: { userId, revision: { gt: since } }, orderBy: { revision: 'asc' }, take, select: fields })
  }

  prune(db: Db, before: Date) {
    return deleteTombstones(db, 'Loan', before)
  }
}
