import { Controller, Get } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { SuperAdmin } from '../../../core/access/access'
import { ZodQuery } from '../../../core/http/zod-query'
import { type ListAuditQuery, listAuditQuery } from '../dto/overview.dto'
import { OverviewService } from '../services/overview.service'

/** Super admins: the numbers on the admin site's first page, and the audit log. */
@ApiTags('Admin: Overview')
@ApiBearerAuth()
@SuperAdmin()
@Controller('admin')
export class OverviewController {
  constructor(private readonly overview: OverviewService) {}

  @Get('overview')
  summary() {
    return this.overview.summary()
  }

  @Get('audit')
  audit(@ZodQuery(listAuditQuery) query: ListAuditQuery) {
    return this.overview.audit(query)
  }
}
