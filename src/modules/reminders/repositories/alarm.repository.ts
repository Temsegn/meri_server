import { Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { deleteTombstones } from '../../../core/sync/sync.service'

const alarmFields = { id: true, time: true, label: true, days: true, enabled: true, snoozeMinutes: true, updatedAt: true, revision: true, deletedAt: true } as const

export type AlarmData = Omit<Prisma.AlarmUncheckedCreateInput, 'userId' | 'revision' | 'deletedAt'>

/** The only code that touches the Alarm table. */
@Injectable()
export class AlarmRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Whatever exists under these ids, whoever owns it: the caller decides, and never reveals someone else's. */
  stored(db: Db, ids: string[]) {
    return db.alarm.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true, updatedAt: true, deletedAt: true } })
  }

  async create(db: Db, userId: string, alarms: AlarmData[]) {
    await db.alarm.createMany({ data: alarms.map((alarm) => ({ ...alarm, userId })) })
  }

  async replace(db: Db, { id, ...data }: AlarmData) {
    await db.alarm.update({ where: { id }, data })
  }

  async markDeleted(db: Db, id: string, updatedAt: Date) {
    await db.alarm.update({ where: { id }, data: { updatedAt, deletedAt: new Date() } })
  }

  changedSince(userId: string, since: number, take: number) {
    return this.prisma.alarm.findMany({ where: { userId, revision: { gt: since } }, orderBy: { revision: 'asc' }, take, select: alarmFields })
  }

  prune(db: Db, before: Date) {
    return deleteTombstones(db, 'Alarm', before)
  }
}
