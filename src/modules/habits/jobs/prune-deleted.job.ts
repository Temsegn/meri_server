import { Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { SyncService } from '../../../core/sync/sync.service'
import { HABITS_SCOPE } from '../constants/habits.constants'
import { ChallengeRepository } from '../repositories/challenge.repository'
import { HabitRepository } from '../repositories/habit.repository'
import { HabitLogRepository } from '../repositories/habit-log.repository'

const DAY_MS = 86_400_000

/** Removes deleted habit records after the retention window (see `SyncService.pruneDeleted`). */
@Injectable()
export class PruneDeletedJob implements OnModuleInit {
  private readonly logger = new Logger(PruneDeletedJob.name)

  constructor(
    private readonly jobs: JobQueue,
    private readonly sync: SyncService,
    private readonly habits: HabitRepository,
    private readonly logs: HabitLogRepository,
    private readonly challenges: ChallengeRepository,
  ) {}

  onModuleInit() {
    this.jobs.every('habits.prune-deleted', DAY_MS, () => this.run())
  }

  async run() {
    // Check-ins before habits: removing a habit would take its deleted check-ins without counting their revisions.
    const top = await this.sync.pruneDeleted(HABITS_SCOPE, [
      (tx, before) => this.logs.prune(tx, before),
      (tx, before) => this.challenges.prune(tx, before),
      (tx, before) => this.habits.prune(tx, before),
    ])
    if (top !== null) this.logger.log(`Removed deleted habit records up to revision ${top}.`)
  }
}
