import { Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { type AccessUser, CurrentUser } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodQuery } from '../../../core/http/zod-query'
import { sinceQuery } from '../../../core/sync/sync'
import { type PushChangesDto, pushChangesSchema } from '../dto/finance.dto'
import { FinanceSyncService } from '../services/finance-sync.service'

/** The signed-in user’s money records, synced with their phones. */
@ApiTags('App: finance')
@ApiBearerAuth()
@Controller('finance')
export class FinanceController {
  constructor(private readonly finance: FinanceSyncService) {}

  @Get('changes')
  pull(@CurrentUser() user: AccessUser, @ZodQuery(sinceQuery) query: { since: number }) {
    return this.finance.pull(user.userId, query.since)
  }

  /** 204: saved; pull next to get the result of every change, including other phones'. */
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('changes')
  push(@CurrentUser() user: AccessUser, @ZodBody(pushChangesSchema) body: PushChangesDto) {
    return this.finance.push(user.userId, body)
  }
}
