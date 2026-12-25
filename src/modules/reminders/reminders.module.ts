import { Module } from '@nestjs/common'
import { RemindersController } from './controllers/reminders.controller'
import { PruneDeletedAlarmsJob } from './jobs/prune-deleted-alarms.job'
import { AlarmRepository } from './repositories/alarm.repository'
import { RemindersSyncService } from './services/reminders-sync.service'

@Module({ controllers: [RemindersController], providers: [AlarmRepository, RemindersSyncService, PruneDeletedAlarmsJob] })
export class RemindersModule {}
