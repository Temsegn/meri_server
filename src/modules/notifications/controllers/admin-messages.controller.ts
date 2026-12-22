import { Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { type AccessUser, CurrentUser, SuperAdmin } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodQuery } from '../../../core/http/zod-query'
import { type ListMessagesQuery, listMessagesQuery, type SendMessageDto, sendMessageSchema } from '../dto/admin-messages.dto'
import { AdminMessagesService } from '../services/admin-messages.service'

/** Super admins: messages to every app user. */
@ApiTags('Admin: messages')
@ApiBearerAuth()
@SuperAdmin()
@Controller('admin/messages')
export class AdminMessagesController {
  constructor(private readonly messages: AdminMessagesService) {}

  /** 202: accepted; users get it over the next moments, and `finishedAt` is set when all have it. */
  @HttpCode(HttpStatus.ACCEPTED)
  @Post()
  send(@CurrentUser() user: AccessUser, @ZodBody(sendMessageSchema) body: SendMessageDto) {
    return this.messages.send(user, body)
  }

  @Get()
  list(@ZodQuery(listMessagesQuery) query: ListMessagesQuery) {
    return this.messages.list(query.cursor)
  }
}
