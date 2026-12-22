import { Injectable } from '@nestjs/common'
import type { NotificationType } from '@prisma/client'
import type { AccessUser } from '../../../core/access/access'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { NotificationsErrors } from '../constants/notifications.errors'
import type { RegisterDeviceDto, UpdateSettingsDto } from '../dto/notifications.dto'
import { PUSH_JOB, type PushJob } from '../jobs/push-delivery.job'
import { DeviceTokenRepository } from '../repositories/device-token.repository'
import { NotificationRepository } from '../repositories/notification.repository'
import { NotificationSettingsRepository } from '../repositories/notification-settings.repository'

const PAGE_SIZE = 30

/** The in-app list, the devices that receive push messages, and which kinds of push a user wants. */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationRepository,
    private readonly devices: DeviceTokenRepository,
    private readonly settings: NotificationSettingsRepository,
    private readonly jobs: JobQueue,
  ) {}

  /** Called by the app after sign-in and whenever the push service gives the phone a new token. */
  async registerDevice(caller: AccessUser, device: RegisterDeviceDto) {
    await this.prisma.$transaction(async (tx) => {
      await this.devices.release(tx, device.token, caller.sessionId)
      await this.devices.save(tx, { sessionId: caller.sessionId, userId: caller.userId, ...device })
    })
  }

  async list(userId: string, cursor?: string) {
    const [rows, unreadCount] = await Promise.all([this.notifications.list(userId, cursor, PAGE_SIZE + 1), this.notifications.countUnread(userId)])
    const items = rows.slice(0, PAGE_SIZE)
    return { items, nextCursor: rows.length > PAGE_SIZE ? items[items.length - 1].id : null, unreadCount }
  }

  async markRead(userId: string, id: string) {
    if (!(await this.notifications.markRead(userId, id))) throw NotificationsErrors.notFound()
  }

  markAllRead(userId: string) {
    return this.notifications.markAllRead(userId)
  }

  /** Security alerts are always on, so they aren't listed. */
  getSettings(userId: string) {
    return this.settings.find(this.prisma, userId)
  }

  updateSettings(userId: string, changes: UpdateSettingsDto) {
    return this.settings.update(userId, changes)
  }

  /**
   * Adds an item to the user's in-app list and, unless the user turned that kind off, queues a push to each of their
   * signed-in devices: all inside the caller's transaction, so nothing is sent for a change that wasn't saved.
   */
  async notify(db: Db, userId: string, message: { type: NotificationType; title: string; body: string }, options: { exceptSessionId?: string } = {}) {
    const item = await this.notifications.create(db, { userId, ...message })
    if (message.type !== 'security' && !(await this.settings.find(db, userId))[message.type]) return item
    for (const sessionId of await this.devices.sessionsOf(db, userId, options.exceptSessionId)) {
      const job: PushJob = { sessionId, notificationId: item.id, ...message }
      await this.jobs.add(PUSH_JOB, job, { tx: db })
    }
    return item
  }
}
