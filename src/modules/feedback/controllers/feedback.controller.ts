import { Controller, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { type AccessUser, CurrentUser } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { type SendFeedbackDto, sendFeedbackSchema } from '../dto/feedback.dto'
import { FeedbackService } from '../services/feedback.service'

/** Writing to the Meri team: a problem, an idea or thanks. */
@ApiTags('App: Feedback')
@ApiBearerAuth()
@Controller('feedback')
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Post()
  send(@CurrentUser() user: AccessUser, @ZodBody(sendFeedbackSchema) body: SendFeedbackDto) {
    return this.feedback.send(user.userId, body)
  }
}
