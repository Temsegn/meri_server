import { Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { idSchema } from '../../../common/validation/id'
import { type AccessUser, CurrentUser } from '../../../core/access/access'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { CoursesService } from '../services/courses.service'

/** Published courses, with the signed-in user’s progress. */
@ApiTags('App: courses')
@ApiBearerAuth()
@Controller('courses')
export class CoursesController {
  constructor(private readonly courses: CoursesService) {}

  @Get()
  list(@CurrentUser() user: AccessUser) {
    return this.courses.list(user.userId)
  }

  @Get(':id')
  view(@CurrentUser() user: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string) {
    return this.courses.view(user.userId, id)
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Post(':id/steps/:stepId/done')
  markDone(@CurrentUser() user: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string, @Param('stepId', new ZodPipe(idSchema)) stepId: string) {
    return this.courses.markDone(user.userId, id, stepId)
  }
}
