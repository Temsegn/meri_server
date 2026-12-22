import { Injectable } from '@nestjs/common'
import { type Language, Prisma } from '@prisma/client'
import type { AccessUser } from '../../../core/access/access'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { IdentityConfirmation } from '../../../core/security/identity-confirmation'
import { UsersErrors } from '../constants/users.errors'
import type { UpdateMeDto } from '../dto/me.dto'
import { AccountDeleted } from '../events/account-deleted.event'
import { UserRepository } from '../repositories/user.repository'

/** One account per phone number and per email, even when two requests race. */
async function unique<T>(write: Promise<T>) {
  try {
    return await write
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const fields = (error.meta?.target as string[] | undefined) ?? []
      throw fields.includes('email') ? UsersErrors.emailTaken() : UsersErrors.phoneTaken()
    }
    throw error
  }
}

/** Accounts: the profile, deleting and restoring. Users knows nothing about PINs, passwords or sessions. */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserRepository,
    private readonly confirmation: IdentityConfirmation,
    private readonly events: EventBus,
  ) {}

  /** A usable account; deleted and suspended ones are not found. */
  find(where: { id: string } | { phone: string } | { email: string }) {
    return this.users.find(where)
  }

  /** Why the account on this number can't be used: deleted (an app user may restore it) or suspended. Null if neither. */
  async findUnusable(phone: string) {
    const user = await this.users.findUnusable(phone)
    if (!user) return null
    const deleted = Boolean(user.deletedAt) && user.role === 'USER'
    return { id: user.id, name: user.name, deleted, suspended: Boolean(user.suspendedAt), suspendReason: user.suspendReason }
  }

  create(db: Db, data: { phone: string; name: string }) {
    return unique(this.users.create(db, data))
  }

  /** A removed super admin with this email comes back instead of a second account being made. */
  async createAdmin(db: Db, data: { email: string; phone: string; name: string }) {
    const removed = await this.users.findRemovedAdmin(db, data.email)
    return unique(removed ? this.users.reinstateAdmin(db, removed.id, { name: data.name, phone: data.phone }) : this.users.createAdmin(db, data))
  }

  update(userId: string, changes: UpdateMeDto) {
    return this.users.update(userId, changes)
  }

  /** The number is checked by the caller (an SMS proof); users only makes sure no one else has it. */
  changePhone(db: Db, id: string, phone: string) {
    return unique(this.users.changePhone(db, id, phone))
  }

  updateAdmin(db: Db, id: string, data: { phone: string; name: string }) {
    return unique(this.users.updateAdmin(db, id, data))
  }

  /**
   * After the PIN was confirmed: the account is marked deleted and disappears at once (every request is refused);
   * the data stays so it can be restored. Super admins are removed by another super admin instead.
   */
  async delete(caller: AccessUser, confirmToken: string) {
    await this.confirmation.assert(caller, confirmToken)
    if (caller.role !== 'USER') throw UsersErrors.adminCannotDelete()
    await this.prisma.$transaction(async (tx) => {
      if (await this.users.softDelete(tx, caller.userId)) await this.events.publish(tx, AccountDeleted, { userId: caller.userId })
    })
  }

  /** The caller proved the number and set a new PIN; the account and all its data come back. */
  restore(db: Db, id: string) {
    return this.users.restore(db, id)
  }

  /** For messages to everyone: usable app users in batches, optionally only those using one language. */
  appUserIds(filter: { language?: Language; after?: string }, take: number) {
    return this.users.appUserIds(filter, take)
  }
}
