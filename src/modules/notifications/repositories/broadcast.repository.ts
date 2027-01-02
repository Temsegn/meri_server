import { Injectable } from '@nestjs/common'
import type { Language, MessageKind } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

const summary = { id: true, senderId: true, title: true, body: true, kind: true, language: true, userIds: true, recipients: true, createdAt: true, finishedAt: true } as const

/** The only code that touches the Broadcast table. */
@Injectable()
export class BroadcastRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(db: Db, data: { senderId: string; title: string; body: string; kind: MessageKind; language?: Language; userIds?: string[] }) {
    return db.broadcast.create({ data, select: summary })
  }

  find(id: string) {
    return this.prisma.broadcast.findUnique({ where: { id }, select: { title: true, body: true, kind: true, language: true, userIds: true, cursor: true, finishedAt: true } })
  }

  /**
   * Marks a batch done, only if no other run did it first (the cursor is still where this run found it).
   * False means it was done already, and the caller must send nothing.
   */
  async advance(db: Db, id: string, batch: { from: string | null; to: string | null; reached: number; last: boolean }) {
    const { count } = await db.broadcast.updateMany({
      where: { id, cursor: batch.from, finishedAt: null },
      data: { cursor: batch.to, recipients: { increment: batch.reached }, finishedAt: batch.last ? new Date() : undefined },
    })
    return count === 1
  }

  /** How many messages were ever sent, and how many times one reached a user. */
  async totals() {
    const { _count, _sum } = await this.prisma.broadcast.aggregate({ _count: true, _sum: { recipients: true } })
    return { total: _count, deliveries: _sum.recipients ?? 0 }
  }

  /** Newest first. `after` is the last id of the previous page. */
  list(after: string | undefined, take: number) {
    return this.prisma.broadcast.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      select: summary,
    })
  }
}
