import { Controller, Get, Query } from '@nestjs/common'
import { CurrentUser, type AuthUser } from '../../../common/decorators/auth.decorators'
import { dateRangeQuery, inRange, type DateRange } from '../../../common/dto/date-range.dto'
import { ZodPipe } from '../../../common/pipes/zod.pipe'
import { SyncService } from '../../synchronization/sync/sync.service'
import type { Task } from './tasks.collections'

@Controller('tasks')
export class TasksController {
  constructor(private readonly sync: SyncService) {}

  /** Tasks in a date range (all when no range), in timeline order. */
  @Get()
  async list(@CurrentUser() user: AuthUser, @Query(new ZodPipe(dateRangeQuery)) range: DateRange) {
    const items = (await this.sync.live<Task>(user.userId, 'tasks')).map((r) => r.data).filter((t) => inRange(t.date, range))
    items.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '99:99').localeCompare(b.time ?? '99:99'))
    return { items, done: items.filter((t) => t.done).length, total: items.length }
  }
}
