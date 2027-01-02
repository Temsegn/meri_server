import { Injectable } from '@nestjs/common'
import type { MessageKind, NotificationType } from '@prisma/client'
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

/** `kind` is set on super admins' messages; one shown only in the app is never pushed. */
type Message = { type: NotificationType; kind?: MessageKind; title: string; body: string }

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
  async notify(db: Db, userId: string, message: Message, options: { exceptSessionId?: string } = {}) {
    const item = await this.notifications.create(db, { userId, ...message })
    await this.queuePushes(db, [{ id: item.id, userId }], message, options.exceptSessionId)
    return item
  }

  /** The same message to many users at once (a batch of a broadcast), with the same rules as `notify`. */
  async notifyMany(db: Db, userIds: string[], message: Message) {
    if (!userIds.length) return
    const items = await this.notifications.createMany(db, userIds.map((userId) => ({ userId, ...message })))
    if (message.kind !== 'app') await this.queuePushes(db, items, message)
  }

  private async queuePushes(db: Db, items: { id: string; userId: string }[], { type, title, body }: Message, exceptSessionId?: string) {
    const muted = type === 'security' ? new Set<string>() : await this.settings.mutedAmong(db, items.map((item) => item.userId), type)
    const itemOf = new Map(items.filter((item) => !muted.has(item.userId)).map((item) => [item.userId, item.id]))
    if (!itemOf.size) return
    const devices = await this.devices.sessionsOf(db, [...itemOf.keys()], exceptSessionId)
    const jobs = devices.map((device): PushJob => ({ sessionId: device.sessionId, notificationId: itemOf.get(device.userId) as string, type, title, body }))
    await this.jobs.addMany(PUSH_JOB, jobs, { tx: db })
  }
}
