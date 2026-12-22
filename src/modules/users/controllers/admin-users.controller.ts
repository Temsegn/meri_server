import { Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { idSchema } from '../../../common/validation/id'
import { type AccessUser, CurrentUser, SuperAdmin } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { ZodQuery } from '../../../core/http/zod-query'
import { type ListUsersQuery, listUsersQuery, type SetStatusDto, setStatusSchema } from '../dto/admin-users.dto'
import { AdminUsersService } from '../services/admin-users.service'

/** Super admins: finding and helping users, suspending abuse, managing the admin team. Every call is audited. */
@ApiTags('Admin: users and team')
@ApiBearerAuth()
@SuperAdmin()
@Controller('admin')
export class AdminUsersController {
  constructor(private readonly admin: AdminUsersService) {}

  @Get('users')
  list(@CurrentUser() user: AccessUser, @ZodQuery(listUsersQuery) query: ListUsersQuery) {
    return this.admin.list(user, query)
  }

  @Get('users/:id')
  view(@CurrentUser() user: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string) {
    return this.admin.view(user, id)
  }

  @HttpCode(HttpStatus.OK)
  @Post('users/:id/status')
  setStatus(@CurrentUser() user: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string, @ZodBody(setStatusSchema) body: SetStatusDto) {
    return this.admin.setStatus(user, id, body)
  }

  @Get('team')
  team(@CurrentUser() user: AccessUser) {
    return this.admin.team(user)
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('team/:id/remove')
  remove(@CurrentUser() user: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string) {
    return this.admin.removeAdmin(user, id)
  }
}
