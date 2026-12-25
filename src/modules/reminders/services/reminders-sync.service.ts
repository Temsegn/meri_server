import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'
import { assertPushSize, decide, entries, pullPage, SYNC_LIMITS } from '../../../core/sync/sync'
import { SyncService } from '../../../core/sync/sync.service'
import { REMINDERS_SCOPE } from '../constants/reminders.constants'
import type { PushChangesDto } from '../dto/reminders.dto'
import { alarmView } from '../dto/reminders.view'
import { type AlarmData, AlarmRepository } from '../repositories/alarm.repository'

/** Keeps a user's alarms the same on all their phones, by core/sync's rules. */
@Injectable()
export class RemindersSyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: SyncService,
    private readonly alarms: AlarmRepository,
  ) {}

  async pull(userId: string, since: number) {
    await this.sync.assertFresh(REMINDERS_SCOPE, since)
    return pullPage(since, { alarms: entries(await this.alarms.changedSince(userId, since, SYNC_LIMITS.page + 1), alarmView) })
  }

  async push(userId: string, { alarms: changes }: PushChangesDto) {
    assertPushSize(changes)
    if (!changes.length) return
    await this.prisma.$transaction(async (tx) => {
      await this.sync.lockUser(tx, REMINDERS_SCOPE, userId)
      const stored = new Map((await this.alarms.stored(tx, changes.map((change) => change.id))).map((row) => [row.id, row]))
      const created: AlarmData[] = []
      for (const change of changes) {
        const action = decide(change, stored.get(change.id), userId)
        if (action === 'skip') continue
        if (change.deleted) {
          await this.alarms.markDeleted(tx, change.id, change.updatedAt)
          continue
        }
        const { deleted: _, ...alarm } = change
        if (action === 'create') created.push(alarm)
        else await this.alarms.replace(tx, alarm)
      }
      if (created.length) await this.alarms.create(tx, userId, created)
    })
  }
}
