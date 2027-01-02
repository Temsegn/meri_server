import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import type { AccessUser } from '../../../core/access/access'
import { AuditService } from '../../../core/audit/audit.service'
import { PrismaService } from '../../../core/database/prisma.service'
import { UsersService } from '../../users/services/users.service'
import { SubscriptionsErrors } from '../constants/subscriptions.errors'
import type { EndPremiumDto, GrantPremiumDto } from '../dto/admin-premium.dto'
import { SubscriptionsService } from './subscriptions.service'

/** Super admins fixing Premium by hand (a gift, a payment problem). Each change is audited with its reason. */
@Injectable()
export class AdminPremiumService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly subscriptions: SubscriptionsService,
    private readonly audit: AuditService,
  ) {}

  /** Whether the user has Premium, until when, and the periods behind it. */
  async view(admin: AccessUser, userId: string) {
    await this.audit.record({ actorId: admin.userId, action: 'premium.view', targetId: userId })
    return this.subscriptions.status(userId)
  }

  async grant(admin: AccessUser, userId: string, { months, reason }: GrantPremiumDto) {
    await this.assertAppUser(userId)
    return this.prisma.$transaction(async (tx) => {
      const period = await this.subscriptions.addPeriod(tx, userId, { months }, `grant:${randomUUID()}`)
      await this.audit.record({ actorId: admin.userId, action: 'premium.grant', targetId: userId, detail: { months, reason } }, tx)
      return period
    })
  }

  async end(admin: AccessUser, userId: string, { reason }: EndPremiumDto) {
    await this.assertAppUser(userId)
    await this.prisma.$transaction(async (tx) => {
      if (!(await this.subscriptions.end(tx, userId))) throw SubscriptionsErrors.notPremium()
      await this.audit.record({ actorId: admin.userId, action: 'premium.end', targetId: userId, detail: { reason } }, tx)
    })
  }

  /** Premium is for app users with a usable account; super admins don't need it. */
  private async assertAppUser(userId: string) {
    const user = await this.users.find({ id: userId })
    if (user?.role !== 'USER') throw SubscriptionsErrors.userNotFound()
  }
}
