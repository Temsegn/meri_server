import { Injectable, type OnModuleInit } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { UsersService } from '../../users/services/users.service'
import { BroadcastRepository } from '../repositories/broadcast.repository'
import { NotificationsService } from '../services/notifications.service'

export const BROADCAST_JOB = 'notifications.broadcast'
const BATCH = 500

/**
 * Delivers a broadcast 500 users at a time; each batch queues the next in the same transaction, so a crash resumes
 * where it stopped and one broadcast never holds the queue for long.
 */
@Injectable()
export class BroadcastJob implements OnModuleInit {
  constructor(
    private readonly jobs: JobQueue,
    private readonly prisma: PrismaService,
    private readonly broadcasts: BroadcastRepository,
    private readonly users: UsersService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    this.jobs.handle<{ broadcastId: string }>(BROADCAST_JOB, ({ broadcastId }) => this.sendBatch(broadcastId))
  }

  private async sendBatch(broadcastId: string) {
    const broadcast = await this.broadcasts.find(broadcastId)
    if (!broadcast || broadcast.finishedAt) return
    const among = broadcast.userIds.length ? broadcast.userIds : undefined
    const userIds = await this.users.appUserIds({ language: broadcast.language ?? undefined, among, after: broadcast.cursor ?? undefined }, BATCH)
    const last = userIds.length < BATCH
    await this.prisma.$transaction(async (tx) => {
      const batch = { from: broadcast.cursor, to: userIds.at(-1) ?? broadcast.cursor, reached: userIds.length, last }
      if (!(await this.broadcasts.advance(tx, broadcastId, batch))) return
      await this.notifications.notifyMany(tx, userIds, { type: 'message', kind: broadcast.kind, title: broadcast.title, body: broadcast.body })
      if (!last) await this.jobs.add(BROADCAST_JOB, { broadcastId }, { tx })
    })
  }
}
