import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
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

  /** A live account; deleted ones are not found. */
  find(where: { id: string } | { phone: string } | { email: string }) {
    return this.users.find(where)
  }

  /** A deleted account on this number, which signing up again can restore. */
  findDeleted(phone: string) {
    return this.users.findDeleted(phone)
  }

  create(db: Db, data: { phone: string; name: string }) {
    return unique(this.users.create(db, data))
  }

  createAdmin(db: Db, data: { email: string; phone: string; name: string }) {
    return unique(this.users.createAdmin(db, data))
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
}
