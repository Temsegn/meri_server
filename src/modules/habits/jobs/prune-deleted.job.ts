import { Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { SYNC_LIMITS } from '../../../core/sync/sync'
import { SyncService } from '../../../core/sync/sync.service'
import { HABITS_SCOPE } from '../constants/habits.constants'
import { ChallengeRepository } from '../repositories/challenge.repository'
import { HabitRepository } from '../repositories/habit.repository'
import { HabitLogRepository } from '../repositories/habit-log.repository'

const DAY_MS = 86_400_000

/**
 * Removes deleted records once every phone had time to learn about them, and raises the watermark in the same
 * transaction, so a phone that was away longer is told to download everything again instead of missing a deletion.
 */
@Injectable()
export class PruneDeletedJob implements OnModuleInit {
  private readonly logger = new Logger(PruneDeletedJob.name)

  constructor(
    private readonly jobs: JobQueue,
    private readonly prisma: PrismaService,
    private readonly sync: SyncService,
    private readonly habits: HabitRepository,
    private readonly logs: HabitLogRepository,
    private readonly challenges: ChallengeRepository,
  ) {}

  onModuleInit() {
    this.jobs.every('habits.prune-deleted', DAY_MS, () => this.run())
  }

  async run() {
    const before = new Date(Date.now() - SYNC_LIMITS.keepDeletedDays * DAY_MS)
    const top = await this.prisma.$transaction(async (tx) => {
      // Check-ins before habits: removing a habit would take its deleted check-ins without counting their revisions.
      const tops = [await this.logs.prune(tx, before), await this.challenges.prune(tx, before), await this.habits.prune(tx, before)]
      const highest = tops.reduce<bigint | null>((max, value) => (value !== null && (max === null || value > max) ? value : max), null)
      if (highest !== null) await this.sync.raiseWatermark(tx, HABITS_SCOPE, highest)
      return highest
    })
    if (top !== null) this.logger.log(`Removed deleted habit records up to revision ${top}.`)
  }
}
