import { Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { type AccessUser, CurrentUser } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodQuery } from '../../../core/http/zod-query'
import { sinceQuery } from '../../../core/sync/sync'
import { type PushChangesDto, pushChangesSchema } from '../dto/reminders.dto'
import { RemindersSyncService } from '../services/reminders-sync.service'

/** The signed-in user’s alarms, synced with their phones. */
@ApiTags('App: reminders')
@ApiBearerAuth()
@Controller('reminders')
export class RemindersController {
  constructor(private readonly reminders: RemindersSyncService) {}

  @Get('changes')
  pull(@CurrentUser() user: AccessUser, @ZodQuery(sinceQuery) query: { since: number }) {
    return this.reminders.pull(user.userId, query.since)
  }

  /** 204: saved; pull next to get the result of every change, including other phones'. */
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('changes')
  push(@CurrentUser() user: AccessUser, @ZodBody(pushChangesSchema) body: PushChangesDto) {
    return this.reminders.push(user.userId, body)
  }
}
