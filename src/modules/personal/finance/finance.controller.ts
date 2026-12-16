import { Controller, Get, Query } from '@nestjs/common'
import { z } from 'zod'
import { CurrentUser, type AuthUser } from '../../../common/decorators/auth.decorators'
import { dateRangeQuery, type DateRange } from '../../../common/dto/date-range.dto'
import { ZodPipe } from '../../../common/pipes/zod.pipe'
import { SyncService } from '../../synchronization/sync/sync.service'
import type { Budget } from './finance.collections'
import { PersonalFinanceService } from './finance.service'

const monthQuery = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM.')
    .default(() => new Date().toISOString().slice(0, 7)),
})

/** The user's own money: what they record in the app's Finance pages. */
@Controller('finance')
export class PersonalFinanceController {
  constructor(
    private readonly finance: PersonalFinanceService,
    private readonly sync: SyncService,
  ) {}

  @Get('transactions')
  async transactions(@CurrentUser() user: AuthUser, @Query(new ZodPipe(dateRangeQuery)) range: DateRange) {
    return { items: await this.finance.transactions(user.userId, range) }
  }

  @Get('summary')
  summary(@CurrentUser() user: AuthUser, @Query(new ZodPipe(monthQuery)) { month }: z.infer<typeof monthQuery>) {
    return this.finance.summary(user.userId, month)
  }

  @Get('loans')
  async loans(@CurrentUser() user: AuthUser) {
    return { items: await this.finance.loans(user.userId) }
  }

  @Get('budgets')
  async budgets(@CurrentUser() user: AuthUser) {
    return { items: (await this.sync.live<Budget>(user.userId, 'budgets')).map((r) => r.data) }
  }
}
