import { Injectable } from '@nestjs/common'
import type { MessageKind, NotificationType } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

const item = { id: true, type: true, kind: true, title: true, body: true, readAt: true, createdAt: true } as const

/** The only code that touches the Notification table. */
@Injectable()
export class NotificationRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(db: Db, data: { userId: string; type: NotificationType; kind?: MessageKind; title: string; body: string }) {
    return db.notification.create({ data, select: item })
  }

  /** One item per user, in one write. */
  createMany(db: Db, data: { userId: string; type: NotificationType; kind?: MessageKind; title: string; body: string }[]) {
    return db.notification.createManyAndReturn({ data, select: { id: true, userId: true } })
  }

  /** Newest first. `after` is the last id of the previous page. */
  list(userId: string, after: string | undefined, take: number) {
    return this.prisma.notification.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      select: item,
    })
  }

  countUnread(userId: string) {
    return this.prisma.notification.count({ where: { userId, readAt: null } })
  }

  /** False when it isn't the user's; true when it is, read already or not. */
  async markRead(userId: string, id: string) {
    const { count } = await this.prisma.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: new Date() } })
    return count === 1 || (await this.prisma.notification.count({ where: { id, userId } })) === 1
  }

  async markAllRead(userId: string) {
    await this.prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } })
  }
}
