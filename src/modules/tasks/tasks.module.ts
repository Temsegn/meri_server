import { Module } from '@nestjs/common'
import { TasksController } from './controllers/tasks.controller'
import { PruneDeletedTasksJob } from './jobs/prune-deleted-tasks.job'
import { DailyReviewRepository } from './repositories/daily-review.repository'
import { TaskRepository } from './repositories/task.repository'
import { TasksSyncService } from './services/tasks-sync.service'

@Module({
  controllers: [TasksController],
  providers: [TaskRepository, DailyReviewRepository, TasksSyncService, PruneDeletedTasksJob],
})
export class TasksModule {}
