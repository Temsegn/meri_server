import { Controller, Get, Param, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { idSchema } from '../../../common/validation/id'
import { type AccessUser, CurrentUser, SuperAdmin } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodQuery } from '../../../core/http/zod-query'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { type ListPlatformQuery, listPlatformQuery, type TransferDto, transferSchema } from '../dto/platform.dto'
import { PlatformLedger } from '../services/platform-ledger.service'

/** Super admins: the platform's balance (Premium payments in; rewards, transfers and Chapa fees out), and sending ETB to a user. */
@ApiTags('Admin: Platform balance')
@ApiBearerAuth()
@SuperAdmin()
@Controller('admin')
export class AdminPlatformController {
  constructor(private readonly platform: PlatformLedger) {}

  @Get('platform')
  summary() {
    return this.platform.summary()
  }

  @Get('platform/entries')
  list(@ZodQuery(listPlatformQuery) query: ListPlatformQuery) {
    return this.platform.list(query)
  }

  /** 201: the ETB is in the user's wallet. Needs a confirm token from POST /auth/confirm with the admin's password. */
  @Post('users/:id/wallet/transfer')
  transfer(@CurrentUser() admin: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string, @ZodBody(transferSchema) body: TransferDto) {
    return this.platform.transfer(admin, id, body)
  }
}
