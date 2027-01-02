import { Controller, Get } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { SuperAdmin } from '../../../core/access/access'
import { ZodQuery } from '../../../core/http/zod-query'
import { type ListAuditQuery, listAuditQuery, type ReportQuery, reportQuery } from '../dto/overview.dto'
import { ActivityService } from '../services/activity.service'
import { OverviewService } from '../services/overview.service'

/** Super admins: the numbers on the admin site's first page, and what admins changed. */
@ApiTags('Admin: Overview')
@ApiBearerAuth()
@SuperAdmin()
@Controller('admin')
export class OverviewController {
  constructor(
    private readonly overview: OverviewService,
    private readonly activity: ActivityService,
  ) {}

  @Get('overview')
  summary() {
    return this.overview.summary()
  }

  /** New users, Premium sales, withdrawals and rewards in a period: today, or the last 7, 30, 91, 182 or 364 days, or all. */
  @Get('report')
  report(@ZodQuery(reportQuery) query: ReportQuery) {
    return this.overview.report(query)
  }

  @Get('audit')
  audit(@ZodQuery(listAuditQuery) query: ListAuditQuery) {
    return this.activity.list(query)
  }
}
