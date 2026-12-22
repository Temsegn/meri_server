import { Injectable } from '@nestjs/common'
import type { AccessUser } from '../../../core/access/access'
import { AuditService } from '../../../core/audit/audit.service'
import { PrismaService } from '../../../core/database/prisma.service'
import { JobQueue } from '../../../core/queue/job-queue.service'
import type { SendMessageDto } from '../dto/admin-messages.dto'
import { BROADCAST_JOB } from '../jobs/broadcast.job'
import { BroadcastRepository } from '../repositories/broadcast.repository'

const PAGE_SIZE = 30

/** Super admins' messages to every app user (or one language's users). Sending is audited with the message. */
@Injectable()
export class AdminMessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly broadcasts: BroadcastRepository,
    private readonly audit: AuditService,
    private readonly jobs: JobQueue,
  ) {}

  /** Saved, audited and queued together; delivery happens in the background. */
  send(caller: AccessUser, message: SendMessageDto) {
    return this.prisma.$transaction(async (tx) => {
      const broadcast = await this.broadcasts.create(tx, { senderId: caller.userId, ...message })
      await this.audit.record({ actorId: caller.userId, action: 'messages.send', targetId: broadcast.id, detail: { language: message.language ?? 'all' } }, tx)
      await this.jobs.add(BROADCAST_JOB, { broadcastId: broadcast.id }, { tx })
      return broadcast
    })
  }

  async list(cursor?: string) {
    const rows = await this.broadcasts.list(cursor, PAGE_SIZE + 1)
    const items = rows.slice(0, PAGE_SIZE)
    return { items, nextCursor: rows.length > PAGE_SIZE ? items[items.length - 1].id : null }
  }
}
