import { Injectable } from '@nestjs/common'
import type { AccessUser } from '../../../core/access/access'
import { AuditService } from '../../../core/audit/audit.service'
import { SubscriptionsService } from '../../subscriptions/services/subscriptions.service'
import type { ListUsersQuery } from '../dto/overview.dto'
import { PeopleRepository } from '../repositories/people.repository'

const PAGE_SIZE = 50

/** Finding app users, and what a user paid, earned and took out. Every look is audited. */
@Injectable()
export class PeopleService {
  constructor(
    private readonly people: PeopleRepository,
    private readonly subscriptions: SubscriptionsService,
    private readonly audit: AuditService,
  ) {}

  async list(admin: AccessUser, query: ListUsersQuery) {
    const { items, counts } = await this.people.list(query, PAGE_SIZE)
    await this.audit.record({ actorId: admin.userId, action: 'users.list', detail: query.search ? { search: query.search } : undefined })
    const total = counts[query.show]
    return { items, counts, total, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) }
  }

  /** One list, newest first. */
  async money(admin: AccessUser, userId: string) {
    const [{ payments, rewards, withdrawals }, plans] = await Promise.all([this.people.money(userId), this.subscriptions.planNames()])
    await this.audit.record({ actorId: admin.userId, action: 'users.money', targetId: userId })
    const items = [
      ...payments.map(({ plan, ...row }) => ({ ...row, kind: 'premium_payment' as const, text: plans.get(plan) ?? plan })),
      ...rewards.map(({ note, ...row }) => ({ ...row, text: note, status: 'paid' as const })),
      ...withdrawals.map(({ bankName, accountNumber, ...row }) => ({ ...row, kind: 'withdrawal' as const, text: `${bankName} ending ${accountNumber.slice(-4)}` })),
    ]
    return { items: items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()) }
  }
}
