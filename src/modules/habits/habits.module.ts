import { Module } from '@nestjs/common'
import { HabitsController } from './controllers/habits.controller'
import { PruneDeletedJob } from './jobs/prune-deleted.job'
import { ChallengeRepository } from './repositories/challenge.repository'
import { HabitRepository } from './repositories/habit.repository'
import { HabitLogRepository } from './repositories/habit-log.repository'
import { HabitsSyncService } from './services/habits-sync.service'

@Module({
  controllers: [HabitsController],
  providers: [HabitRepository, HabitLogRepository, ChallengeRepository, HabitsSyncService, PruneDeletedJob],
})
export class HabitsModule {}
