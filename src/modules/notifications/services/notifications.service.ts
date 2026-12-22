import { Injectable } from '@nestjs/common'
import type { NotificationType } from '@prisma/client'
import type { AccessUser } from '../../../core/access/access'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { NotificationsErrors } from '../constants/notifications.errors'
import type { RegisterDeviceDto } from '../dto/notifications.dto'
import { DeviceTokenRepository } from '../repositories/device-token.repository'
import { NotificationRepository } from '../repositories/notification.repository'

const PAGE_SIZE = 30

/** The in-app list and the devices that receive push messages. */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationRepository,
    private readonly devices: DeviceTokenRepository,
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

  /** Adds an item to the user's in-app list, inside the caller's transaction. Push delivery comes in the next step. */
  notify(db: Db, userId: string, message: { type: NotificationType; title: string; body: string }) {
    return this.notifications.create(db, { userId, ...message })
  }
}
