import { Controller, Get, Query } from '@nestjs/common'
import { CurrentUser, type AuthUser } from '../../../common/decorators/auth.decorators'
import { dateRangeQuery, inRange, type DateRange } from '../../../common/dto/date-range.dto'
import { ZodPipe } from '../../../common/pipes/zod.pipe'
import { SyncService } from '../../synchronization/sync/sync.service'

@Controller('plans')
export class PlansController {
  constructor(private readonly sync: SyncService) {}

  /** Daily reviews in a date range, newest first. */
  @Get('reviews')
  async reviews(@CurrentUser() user: AuthUser, @Query(new ZodPipe(dateRangeQuery)) range: DateRange) {
    const rows = await this.sync.live<{ date: string }>(user.userId, 'reviews')
    return { items: rows.filter((r) => inRange(r.key, range)).map((r) => r.data).reverse() }
  }
}
