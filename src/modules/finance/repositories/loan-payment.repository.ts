import { Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { deleteTombstones } from '../../../core/sync/sync.service'

const fields = { id: true, loanId: true, amount: true, date: true, method: true, note: true, updatedAt: true, revision: true, deletedAt: true } as const

export type LoanPaymentData = Omit<Prisma.LoanPaymentUncheckedCreateInput, 'userId' | 'revision' | 'deletedAt'>

/** The only code that touches the LoanPayment table. */
@Injectable()
export class LoanPaymentRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Whatever exists under these ids, whoever owns it: the caller decides, and never reveals someone else's. */
  stored(db: Db, ids: string[]) {
    return db.loanPayment.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true, updatedAt: true, deletedAt: true } })
  }

  async create(db: Db, userId: string, rows: LoanPaymentData[]) {
    await db.loanPayment.createMany({ data: rows.map((row) => ({ ...row, userId })) })
  }

  async replace(db: Db, { id, ...data }: LoanPaymentData) {
    await db.loanPayment.update({ where: { id }, data })
  }

  async markDeleted(db: Db, id: string, updatedAt: Date) {
    await db.loanPayment.update({ where: { id }, data: { updatedAt, deletedAt: new Date() } })
  }

  /** A deleted loan takes its payments with it, so the user's other phones drop them too. */
  async markDeletedFor(db: Db, loanId: string, updatedAt: Date) {
    await db.loanPayment.updateMany({ where: { loanId, deletedAt: null }, data: { updatedAt, deletedAt: new Date() } })
  }

  changedSince(userId: string, since: number, take: number) {
    return this.prisma.loanPayment.findMany({ where: { userId, revision: { gt: since } }, orderBy: { revision: 'asc' }, take, select: fields })
  }

  prune(db: Db, before: Date) {
    return deleteTombstones(db, 'LoanPayment', before)
  }
}
