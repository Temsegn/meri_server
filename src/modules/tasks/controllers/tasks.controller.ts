import { Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { type AccessUser, CurrentUser } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodQuery } from '../../../core/http/zod-query'
import { sinceQuery } from '../../../core/sync/sync'
import { type PushChangesDto, pushChangesSchema } from '../dto/tasks.dto'
import { TasksSyncService } from '../services/tasks-sync.service'

/** The signed-in user's daily plan: tasks and end-of-day reviews, synced with their phones. */
@ApiTags('App: tasks')
@ApiBearerAuth()
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksSyncService) {}

  @Get('changes')
  pull(@CurrentUser() user: AccessUser, @ZodQuery(sinceQuery) query: { since: number }) {
    return this.tasks.pull(user.userId, query.since)
  }

  /** 204: saved; pull next to get the result of every change, including other phones'. */
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('changes')
  push(@CurrentUser() user: AccessUser, @ZodBody(pushChangesSchema) body: PushChangesDto) {
    return this.tasks.push(user.userId, body)
  }
}
