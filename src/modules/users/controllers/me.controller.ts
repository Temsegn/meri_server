import { Controller, Get, HttpCode, HttpStatus, Patch, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { type AccessUser, CurrentUser } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { type DeleteMeDto, deleteMeSchema, type UpdateMeDto, updateMeSchema } from '../dto/me.dto'
import { UsersService } from '../services/users.service'

/** The signed-in user's own account. */
@ApiTags('App: my account')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  constructor(private readonly users: UsersService) {}

  @Get()
  me(@CurrentUser() user: AccessUser) {
    return this.users.find({ id: user.userId })
  }

  @Patch()
  update(@CurrentUser() user: AccessUser, @ZodBody(updateMeSchema) body: UpdateMeDto) {
    return this.users.update(user.userId, body)
  }

  /** Needs a confirm token from POST /auth/confirm. */
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('delete')
  delete(@CurrentUser() user: AccessUser, @ZodBody(deleteMeSchema) body: DeleteMeDto) {
    return this.users.delete(user, body.confirmToken)
  }
}
