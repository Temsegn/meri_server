import { Injectable } from '@nestjs/common'
import type { AccessUser } from '../../../core/access/access'
import { AuditService } from '../../../core/audit/audit.service'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { UsersService } from '../../users/services/users.service'
import type { SendMessageDto } from '../dto/admin-messages.dto'
import { BROADCAST_JOB } from '../jobs/broadcast.job'
import { BroadcastRepository } from '../repositories/broadcast.repository'

const PAGE_SIZE = 30

/** Super admins' messages to every app user, one language's users or chosen people. Sending is audited with the message. */
@Injectable()
export class AdminMessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly broadcasts: BroadcastRepository,
    private readonly users: UsersService,
    private readonly audit: AuditService,
    private readonly jobs: JobQueue,
  ) {}

  /** Saved, audited and queued together; delivery happens in the background. */
  send(caller: AccessUser, message: SendMessageDto) {
    return this.prisma.$transaction(async (tx) => {
      const broadcast = await this.queue(tx, caller, message)
      const { title, kind, language = 'all', userIds } = message
      await this.audit.record({ actorId: caller.userId, action: 'messages.send', targetId: broadcast.id, detail: { title, kind, language, ...(userIds ? { userIds } : {}) } }, tx)
      return broadcast
    })
  }

  /** The same inside a caller's transaction, which records why it was sent. */
  async queue(tx: Db, caller: AccessUser, message: SendMessageDto) {
    const broadcast = await this.broadcasts.create(tx, { senderId: caller.userId, ...message })
    await this.jobs.add(BROADCAST_JOB, { broadcastId: broadcast.id }, { tx })
    return broadcast
  }

  async list(cursor?: string) {
    const [rows, totals] = await Promise.all([this.broadcasts.list(cursor, PAGE_SIZE + 1), this.broadcasts.totals()])
    const page = rows.slice(0, PAGE_SIZE)
    const names = await this.users.names(page.flatMap((row) => [row.senderId, ...row.userIds]))
    return {
      items: page.map(({ userIds, ...message }) => ({
        ...message,
        senderName: names.get(message.senderId) ?? null,
        /** The chosen people; null when it went to everyone, or to a language. */
        people: userIds.length ? userIds.map((id) => names.get(id) ?? '') : null,
      })),
      nextCursor: rows.length > PAGE_SIZE ? page[page.length - 1].id : null,
      ...totals,
    }
  }
}
