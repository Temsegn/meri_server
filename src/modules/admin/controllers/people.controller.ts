import { Controller, Get, Param } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { idSchema } from '../../../common/validation/id'
import { type AccessUser, CurrentUser, SuperAdmin } from '../../../core/access/access'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { ZodQuery } from '../../../core/http/zod-query'
import { type ListUsersQuery, listUsersQuery } from '../dto/overview.dto'
import { PeopleService } from '../services/people.service'
import { TeamService } from '../services/team.service'

/** Super admins: finding app users, a user's payments and rewards, and the admin team. Every look is audited. */
@ApiTags('Admin: Users and team')
@ApiBearerAuth()
@SuperAdmin()
@Controller('admin')
export class PeopleController {
  constructor(
    private readonly people: PeopleService,
    private readonly teams: TeamService,
  ) {}

  @Get('users')
  list(@CurrentUser() admin: AccessUser, @ZodQuery(listUsersQuery) query: ListUsersQuery) {
    return this.people.list(admin, query)
  }

  @Get('users/:id/money')
  money(@CurrentUser() admin: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string) {
    return this.people.money(admin, id)
  }

  @Get('team')
  team(@CurrentUser() admin: AccessUser) {
    return this.teams.list(admin)
  }
}
