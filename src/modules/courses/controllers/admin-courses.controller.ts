import { Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { idSchema } from '../../../common/validation/id'
import { type AccessUser, CurrentUser, SuperAdmin } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { type SaveCourseDto, saveCourseSchema } from '../dto/courses.dto'
import { AdminCoursesService } from '../services/admin-courses.service'

/** Super admins: writing and publishing courses. Every change is audited. */
@ApiTags('Admin: courses')
@ApiBearerAuth()
@SuperAdmin()
@Controller('admin/courses')
export class AdminCoursesController {
  constructor(private readonly courses: AdminCoursesService) {}

  @Get()
  list() {
    return this.courses.list()
  }

  @Post()
  create(@CurrentUser() admin: AccessUser, @ZodBody(saveCourseSchema) body: SaveCourseDto) {
    return this.courses.create(admin, body)
  }

  @Get(':id')
  view(@Param('id', new ZodPipe(idSchema)) id: string) {
    return this.courses.view(id)
  }

  /** The whole course: steps sent with their id keep it (and everyone's progress); steps left out are removed. */
  @Put(':id')
  update(@CurrentUser() admin: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string, @ZodBody(saveCourseSchema) body: SaveCourseDto) {
    return this.courses.update(admin, id, body)
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  delete(@CurrentUser() admin: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string) {
    return this.courses.delete(admin, id)
  }
}
