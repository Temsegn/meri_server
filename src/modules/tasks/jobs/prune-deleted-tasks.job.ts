import { Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { SyncService } from '../../../core/sync/sync.service'
import { TASKS_SCOPE } from '../constants/tasks.constants'
import { DailyReviewRepository } from '../repositories/daily-review.repository'
import { TaskRepository } from '../repositories/task.repository'

const DAY_MS = 86_400_000

/** Removes deleted tasks and reviews after the retention window (see `SyncService.pruneDeleted`). */
@Injectable()
export class PruneDeletedTasksJob implements OnModuleInit {
  private readonly logger = new Logger(PruneDeletedTasksJob.name)

  constructor(
    private readonly jobs: JobQueue,
    private readonly sync: SyncService,
    private readonly tasks: TaskRepository,
    private readonly reviews: DailyReviewRepository,
  ) {}

  onModuleInit() {
    this.jobs.every('tasks.prune-deleted', DAY_MS, () => this.run())
  }

  async run() {
    const top = await this.sync.pruneDeleted(TASKS_SCOPE, [(tx, before) => this.tasks.prune(tx, before), (tx, before) => this.reviews.prune(tx, before)])
    if (top !== null) this.logger.log(`Removed deleted tasks up to revision ${top}.`)
  }
}
