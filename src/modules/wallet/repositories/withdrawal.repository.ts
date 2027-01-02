import { Injectable } from '@nestjs/common'
import type { WithdrawalStatus } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

const fields = { id: true, userId: true, amountSantim: true, bankCode: true, bankName: true, accountNumber: true, accountName: true, status: true, createdAt: true, settledAt: true } as const
const open: WithdrawalStatus[] = ['pending', 'sending', 'sent', 'review']

export type NewWithdrawal = { userId: string; amountSantim: number; bankCode: number; bankName: string; accountNumber: string; accountName: string; requestKey?: string }

/** The only code that touches the Withdrawal table. Status only moves forward, each step taken by one caller. */
@Injectable()
export class WithdrawalRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(db: Db, withdrawal: NewWithdrawal) {
    return db.withdrawal.create({ data: withdrawal, select: fields })
  }

  async hasOpen(db: Db, userId: string) {
    return Boolean(await db.withdrawal.findFirst({ where: { userId, status: { in: open } }, select: { id: true } }))
  }

  /** The withdrawal this app request already made, if any. */
  byRequestKey(db: Db, userId: string, requestKey: string) {
    return db.withdrawal.findUnique({ where: { userId_requestKey: { userId, requestKey } }, select: fields })
  }

  /** One of the user's own withdrawals; null for anyone else's. */
  ofUserById(userId: string, id: string) {
    return this.prisma.withdrawal.findFirst({ where: { id, userId }, select: fields })
  }

  countSince(db: Db, userId: string, since: Date) {
    return db.withdrawal.count({ where: { userId, createdAt: { gte: since } } })
  }

  latest(userId: string, take: number) {
    return this.prisma.withdrawal.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take, select: fields })
  }

  /** For super admins, newest first. `after` is the last id of the previous page. */
  list(where: { status?: WithdrawalStatus; userId?: string }, after: string | undefined, take: number) {
    return this.prisma.withdrawal.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      select: fields,
    })
  }

  find(id: string) {
    return this.prisma.withdrawal.findUnique({ where: { id }, select: fields })
  }

  /** Waiting for Chapa's answer, oldest first; one of them when `id` is given. */
  unsettled(before: Date, take: number, id?: string) {
    return this.prisma.withdrawal.findMany({ where: { id, status: { in: ['sending', 'sent'] }, createdAt: { lt: before } }, orderBy: { createdAt: 'asc' }, take, select: fields })
  }

  /** Moves it to `to` only from one of `from`; returns the row to the one caller that moved it, else null. */
  async move(db: Db, id: string, from: WithdrawalStatus[], to: WithdrawalStatus) {
    const final = to === 'paid' || to === 'failed'
    const { count } = await db.withdrawal.updateMany({ where: { id, status: { in: from } }, data: { status: to, settledAt: final ? new Date() : undefined } })
    return count === 1 ? db.withdrawal.findUniqueOrThrow({ where: { id }, select: fields }) : null
  }

  /** Every withdrawal of a user, for the balance check. */
  ofUser(db: Db, userId: string) {
    return db.withdrawal.findMany({ where: { userId }, select: { id: true, amountSantim: true, status: true } })
  }
}
