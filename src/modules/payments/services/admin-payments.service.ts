import { Injectable } from '@nestjs/common'
import { toEtb } from '../../../common/money/etb'
import type { AccessUser } from '../../../core/access/access'
import { AuditService } from '../../../core/audit/audit.service'
import { SubscriptionsService } from '../../subscriptions/services/subscriptions.service'
import { UsersService } from '../../users/services/users.service'
import type { ListPaymentsQuery } from '../dto/payments.dto'
import { PaymentRepository } from '../repositories/payment.repository'

const PAGE_SIZE = 50

/** Super admins answering payment questions. Looking is audited, like every admin view of user data. */
@Injectable()
export class AdminPaymentsService {
  constructor(
    private readonly payments: PaymentRepository,
    private readonly users: UsersService,
    private readonly subscriptions: SubscriptionsService,
    private readonly audit: AuditService,
  ) {}

  async list(admin: AccessUser, { cursor, ...filter }: ListPaymentsQuery) {
    const rows = await this.payments.list({ ...filter, after: cursor }, PAGE_SIZE + 1)
    await this.audit.record({ actorId: admin.userId, action: 'payments.list', targetId: filter.userId, detail: filter.status ? { status: filter.status } : undefined })
    const page = rows.slice(0, PAGE_SIZE)
    const [names, plans] = await Promise.all([this.users.names(page.map((row) => row.userId)), this.subscriptions.planNames()])
    return {
      items: page.map(({ amountSantim, ...payment }) => ({ ...payment, userName: names.get(payment.userId) ?? null, planName: plans.get(payment.plan) ?? payment.plan, amountEtb: toEtb(amountSantim) })),
      nextCursor: rows.length > PAGE_SIZE ? page[page.length - 1].id : null,
    }
  }
}
