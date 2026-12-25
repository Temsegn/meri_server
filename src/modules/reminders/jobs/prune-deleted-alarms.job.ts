import { Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { SyncService } from '../../../core/sync/sync.service'
import { REMINDERS_SCOPE } from '../constants/reminders.constants'
import { AlarmRepository } from '../repositories/alarm.repository'

const DAY_MS = 86_400_000

/** Removes deleted alarms after the retention window (see `SyncService.pruneDeleted`). */
@Injectable()
export class PruneDeletedAlarmsJob implements OnModuleInit {
  private readonly logger = new Logger(PruneDeletedAlarmsJob.name)

  constructor(
    private readonly jobs: JobQueue,
    private readonly sync: SyncService,
    private readonly alarms: AlarmRepository,
  ) {}

  onModuleInit() {
    this.jobs.every('reminders.prune-deleted', DAY_MS, () => this.run())
  }

  async run() {
    const top = await this.sync.pruneDeleted(REMINDERS_SCOPE, [(tx, before) => this.alarms.prune(tx, before)])
    if (top !== null) this.logger.log(`Removed deleted alarms up to revision ${top}.`)
  }
}
