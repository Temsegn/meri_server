import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

/** The kinds of push message a user can turn off. */
export type MutableType = 'message' | 'payment' | 'withdrawal' | 'reward'
export type PushSettings = Record<MutableType, boolean>

const columns = { message: true, payment: true, withdrawal: true, reward: true } as const
const allOn: PushSettings = { message: true, payment: true, withdrawal: true, reward: true }

/** The only code that touches the NotificationSettings table. */
@Injectable()
export class NotificationSettingsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async find(db: Db, userId: string): Promise<PushSettings> {
    return (await db.notificationSettings.findUnique({ where: { userId }, select: columns })) ?? allOn
  }

  /** One upsert with only the changed kinds, so two changes at once never undo each other. */
  update(userId: string, changes: Partial<PushSettings>): Promise<PushSettings> {
    return this.prisma.notificationSettings.upsert({ where: { userId }, create: { userId, ...changes }, update: changes, select: columns })
  }
}
