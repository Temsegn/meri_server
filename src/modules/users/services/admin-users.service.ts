import { AccessCache } from '../../../core/access/access-cache'
import { Injectable } from '@nestjs/common'
import type { AccessUser } from '../../../core/access/access'
import { AuditService } from '../../../core/audit/audit.service'
import { lock } from '../../../core/database/locks'
import { PrismaService } from '../../../core/database/prisma.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { UsersErrors } from '../constants/users.errors'
import type { ListUsersQuery, SetStatusDto } from '../dto/admin-users.dto'
import { AccountDeleted } from '../events/account-deleted.event'
import { AccountSuspended } from '../events/account-suspended.event'
import { UserRepository } from '../repositories/user.repository'

const PAGE_SIZE = 50

type State = { deletedAt: Date | null; suspendedAt: Date | null }
const statusOf = (user: State) => (user.deletedAt ? 'deleted' : user.suspendedAt ? 'suspended' : 'active')

/**
 * Super admins managing accounts and their own team. Every view and change is written to the audit log; a change and
 * its log row are saved together. Account details only: never a user's notes, money, files or secrets.
 */
@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserRepository,
    private readonly audit: AuditService,
    private readonly events: EventBus,
    private readonly access: AccessCache,
  ) {}

  async list(admin: AccessUser, query: ListUsersQuery) {
    const rows = await this.users.list({ search: query.search, after: query.cursor }, PAGE_SIZE + 1)
    await this.audit.record({ actorId: admin.userId, action: 'users.list', detail: query.search ? { search: query.search } : undefined })
    const page = rows.slice(0, PAGE_SIZE)
    return {
      items: page.map(({ deletedAt, suspendedAt, ...user }) => ({ ...user, status: statusOf({ deletedAt, suspendedAt }) })),
      nextCursor: rows.length > PAGE_SIZE ? page[page.length - 1].id : null,
    }
  }

  async view(admin: AccessUser, userId: string) {
    const user = await this.users.findAccount(userId)
    if (!user) throw UsersErrors.notFound()
    await this.audit.record({ actorId: admin.userId, action: 'users.view', targetId: userId })
    return { ...user, status: statusOf(user) }
  }

  /** Suspending refuses the account at once; auth then ends its sessions. Super admins are removed, not suspended. */
  async setStatus(admin: AccessUser, userId: string, change: SetStatusDto) {
    const user = await this.users.findAccount(userId)
    if (!user) throw UsersErrors.notFound()
    if (user.role !== 'USER') throw UsersErrors.cannotSuspendAdmin()
    const suspend = change.status === 'suspended'
    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await this.users.setSuspension(tx, userId, suspend ? change.reason : null)
      await this.audit.record(
        { actorId: admin.userId, action: suspend ? 'users.suspend' : 'users.reactivate', targetId: userId, detail: suspend ? { reason: change.reason } : undefined },
        tx,
      )
      if (suspend) await this.events.publish(tx, AccountSuspended, { userId })
      return saved
    })
    if (suspend) this.access.forgetUser(userId)
    return { ...updated, status: statusOf(updated) }
  }

  async team(admin: AccessUser) {
    const items = await this.users.listAdmins()
    await this.audit.record({ actorId: admin.userId, action: 'team.list' })
    return { items }
  }

  /**
   * Removes a super admin: access ends at once, and inviting the same email later brings them back. Never yourself,
   * never the last one; locked so two admins can't remove each other at the same moment.
   */
  async removeAdmin(admin: AccessUser, userId: string) {
    if (userId === admin.userId) throw UsersErrors.cannotRemoveSelf()
    await this.prisma.$transaction(async (tx) => {
      await lock(tx, 'users:admin-team')
      if (!(await this.users.isAdmin(tx, userId))) throw UsersErrors.notFound()
      if ((await this.users.countAdmins(tx)) <= 1) throw UsersErrors.lastAdmin()
      await this.users.softDelete(tx, userId)
      await this.audit.record({ actorId: admin.userId, action: 'team.remove', targetId: userId }, tx)
      await this.events.publish(tx, AccountDeleted, { userId })
    })
    this.access.forgetUser(userId)
  }
}
