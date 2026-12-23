import { Controller, Get } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { type AccessUser, CurrentUser, SuperAdmin } from '../../../core/access/access'
import { ZodQuery } from '../../../core/http/zod-query'
import { type ListPaymentsQuery, listPaymentsQuery } from '../dto/payments.dto'
import { AdminPaymentsService } from '../services/admin-payments.service'

/** Super admins: every payment, for support. */
@ApiTags('Admin: payments')
@ApiBearerAuth()
@SuperAdmin()
@Controller('admin/payments')
export class AdminPaymentsController {
  constructor(private readonly payments: AdminPaymentsService) {}

  @Get()
  list(@CurrentUser() admin: AccessUser, @ZodQuery(listPaymentsQuery) query: ListPaymentsQuery) {
    return this.payments.list(admin, query)
  }
}
