import { Injectable } from '@nestjs/common'
import type { PaymentStatus } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

const view = { id: true, plan: true, amountSantim: true, status: true, createdAt: true, settledAt: true } as const

/** The only code that touches the Payment table. */
@Injectable()
export class PaymentRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: { userId: string; plan: string; months: number; amountSantim: number; method?: string; requestKey?: string }, db: Db = this.prisma) {
    return db.payment.create({ data, select: { id: true } })
  }

  countSince(userId: string, since: Date, db: Db = this.prisma) {
    return db.payment.count({ where: { userId, createdAt: { gte: since } } })
  }

  /** The payment this app request already made, if any. */
  byRequestKey(userId: string, requestKey: string, db: Db = this.prisma) {
    return db.payment.findUnique({ where: { userId_requestKey: { userId, requestKey } }, select: view })
  }

  /** The newest in-app payment still waiting for the customer, started after `since`. */
  openCharge(userId: string, since: Date, db: Db = this.prisma) {
    return db.payment.findFirst({ where: { userId, status: 'pending', method: { not: null }, createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, select: view })
  }

  /** The user's own payment; someone else's is not found. */
  findOwn(userId: string, id: string) {
    return this.prisma.payment.findFirst({ where: { id, userId }, select: view })
  }

  find(id: string) {
    return this.prisma.payment.findUnique({ where: { id }, select: { id: true, userId: true, plan: true, months: true, amountSantim: true, status: true, createdAt: true } })
  }

  /** Settles a pending payment. False if it was already settled, so only one caller ever acts on it. */
  async settle(db: Db, id: string, outcome: { status: 'paid' | 'failed'; chapaRef?: string }) {
    const { count } = await db.payment.updateMany({ where: { id, status: 'pending' }, data: { ...outcome, settledAt: new Date() } })
    return count === 1
  }

  /** For super admins: newest first. `after` is the last id of the previous page. */
  list(filter: { status?: PaymentStatus; userId?: string; after?: string }, take: number) {
    return this.prisma.payment.findMany({
      where: { status: filter.status, userId: filter.userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      ...(filter.after ? { cursor: { id: filter.after }, skip: 1 } : {}),
      select: { ...view, userId: true, chapaRef: true },
    })
  }

  /** Oldest first, so none waits for ever behind newer ones. */
  async pendingBefore(before: Date, take: number) {
    const rows = await this.prisma.payment.findMany({ where: { status: 'pending', createdAt: { lt: before } }, orderBy: { createdAt: 'asc' }, take, select: { id: true } })
    return rows.map((row) => row.id)
  }
}
