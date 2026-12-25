import { Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { idSchema } from '../../../common/validation/id'
import { type AccessUser, CurrentUser, SuperAdmin } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { ZodQuery } from '../../../core/http/zod-query'
import { type ListWithdrawalsQuery, listWithdrawalsQuery, type ResolveWithdrawalDto, resolveWithdrawalSchema } from '../dto/wallet.dto'
import { AdminWithdrawalsService } from '../services/admin-withdrawals.service'

/** Super admins: withdrawals, and settling the ones Chapa never answered about (`status=review`). */
@ApiTags('Admin: withdrawals')
@ApiBearerAuth()
@SuperAdmin()
@Controller('admin/withdrawals')
export class AdminWithdrawalsController {
  constructor(private readonly withdrawals: AdminWithdrawalsService) {}

  @Get()
  list(@ZodQuery(listWithdrawalsQuery) query: ListWithdrawalsQuery) {
    return this.withdrawals.list(query)
  }

  /** Check the payout in Chapa's dashboard first: failed refunds the user, paid closes it. */
  @HttpCode(HttpStatus.OK)
  @Post(':id/resolve')
  resolve(@CurrentUser() admin: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string, @ZodBody(resolveWithdrawalSchema) body: ResolveWithdrawalDto) {
    return this.withdrawals.resolve(admin, id, body)
  }
}
