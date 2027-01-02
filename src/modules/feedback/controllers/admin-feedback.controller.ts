import { Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { idSchema } from '../../../common/validation/id'
import { type AccessUser, CurrentUser, SuperAdmin } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { ZodQuery } from '../../../core/http/zod-query'
import { type FeedbackStatusDto, feedbackStatusSchema, type ListFeedbackQuery, listFeedbackQuery, type ReplyDto, replySchema } from '../dto/feedback.dto'
import { FeedbackService } from '../services/feedback.service'

/** Super admins: reading and answering what users write. */
@ApiTags('Admin: Feedback')
@ApiBearerAuth()
@SuperAdmin()
@Controller('admin/feedback')
export class AdminFeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get()
  list(@ZodQuery(listFeedbackQuery) query: ListFeedbackQuery) {
    return this.feedback.list(query)
  }

  /** The user gets it inside Meri; the feedback is then done. */
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post(':id/reply')
  reply(@CurrentUser() admin: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string, @ZodBody(replySchema) body: ReplyDto) {
    return this.feedback.reply(admin, id, body.message)
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Post(':id/status')
  setDone(@CurrentUser() admin: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string, @ZodBody(feedbackStatusSchema) body: FeedbackStatusDto) {
    return this.feedback.setDone(admin, id, body.done)
  }
}
