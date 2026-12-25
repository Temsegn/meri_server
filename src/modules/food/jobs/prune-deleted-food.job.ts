import { Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { SyncService } from '../../../core/sync/sync.service'
import { FOOD_SCOPE } from '../constants/food.constants'
import { FoodRepository } from '../repositories/food.repository'
import { PlannedMealRepository } from '../repositories/planned-meal.repository'

const DAY_MS = 86_400_000

/** Removes deleted foods and cleared meal slots after the retention window (see `SyncService.pruneDeleted`). */
@Injectable()
export class PruneDeletedFoodJob implements OnModuleInit {
  private readonly logger = new Logger(PruneDeletedFoodJob.name)

  constructor(
    private readonly jobs: JobQueue,
    private readonly sync: SyncService,
    private readonly foods: FoodRepository,
    private readonly meals: PlannedMealRepository,
  ) {}

  onModuleInit() {
    this.jobs.every('food.prune-deleted', DAY_MS, () => this.run())
  }

  async run() {
    const top = await this.sync.pruneDeleted(FOOD_SCOPE, [(tx, before) => this.foods.prune(tx, before), (tx, before) => this.meals.prune(tx, before)])
    if (top !== null) this.logger.log(`Removed deleted food records up to revision ${top}.`)
  }
}
