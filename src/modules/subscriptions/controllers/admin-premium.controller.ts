import { Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { idSchema } from '../../../common/validation/id'
import { type AccessUser, CurrentUser, SuperAdmin } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { type EndPremiumDto, endPremiumSchema, type GrantPremiumDto, grantPremiumSchema } from '../dto/admin-premium.dto'
import { AdminPremiumService } from '../services/admin-premium.service'

/** Super admins: giving or ending a user's Premium by hand. Every change is audited. */
@ApiTags('Admin: Premium')
@ApiBearerAuth()
@SuperAdmin()
@Controller('admin/users/:id/premium')
export class AdminPremiumController {
  constructor(private readonly premium: AdminPremiumService) {}

  @Get()
  view(@CurrentUser() admin: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string) {
    return this.premium.view(admin, id)
  }

  /** 201: the period added, after any Premium the user already has. */
  @Post()
  grant(@CurrentUser() admin: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string, @ZodBody(grantPremiumSchema) body: GrantPremiumDto) {
    return this.premium.grant(admin, id, body)
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('end')
  end(@CurrentUser() admin: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string, @ZodBody(endPremiumSchema) body: EndPremiumDto) {
    return this.premium.end(admin, id, body)
  }
}
