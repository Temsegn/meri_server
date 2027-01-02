import { Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { idSchema } from '../../../common/validation/id'
import { type AccessUser, CurrentUser } from '../../../core/access/access'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { CourseFilesService } from '../services/course-files.service'
import { CoursesService } from '../services/courses.service'

/** Published courses, with the signed-in user’s progress. */
@ApiTags('App: Courses')
@ApiBearerAuth()
@Controller('courses')
export class CoursesController {
  constructor(
    private readonly courses: CoursesService,
    private readonly files: CourseFilesService,
  ) {}

  @Get()
  list(@CurrentUser() user: AccessUser) {
    return this.courses.list(user.userId)
  }

  @Get(':id')
  view(@CurrentUser() user: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string) {
    return this.courses.view(user.userId, id)
  }

  /** A link to download one of the course's files, good for a few minutes. */
  @Get(':id/files/:fileId/link')
  fileLink(@Param('id', new ZodPipe(idSchema)) id: string, @Param('fileId', new ZodPipe(idSchema)) fileId: string) {
    return this.files.downloadLink(id, fileId)
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Post(':id/steps/:stepId/done')
  markDone(@CurrentUser() user: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string, @Param('stepId', new ZodPipe(idSchema)) stepId: string) {
    return this.courses.markDone(user.userId, id, stepId)
  }
}
