import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

/** The only code that touches the AdminInvite table. */
@Injectable()
export class AdminInviteRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** A new link ends any pending one for the same email, so only the latest works. Ended links stay countable. */
  async replace(db: Db, data: { email: string; name: string; phone: string; tokenHash: string; invitedById: string; expiresAt: Date }) {
    const now = new Date()
    await db.adminInvite.updateMany({ where: { email: data.email, acceptedAt: null, expiresAt: { gt: now } }, data: { expiresAt: now } })
    return db.adminInvite.create({ data, select: { id: true } })
  }

  /** Reset links the admin asked for themselves (a self-invite) since `since`. */
  countSelfResetsSince(db: Db, adminId: string, since: Date) {
    return db.adminInvite.count({ where: { invitedById: adminId, createdAt: { gt: since } } })
  }

  async delete(id: string) {
    await this.prisma.adminInvite.deleteMany({ where: { id } })
  }

  findPending(tokenHash: string) {
    return this.prisma.adminInvite.findFirst({
      where: { tokenHash, acceptedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, email: true, name: true, phone: true },
    })
  }

  /** Marks the invite used inside the caller's transaction. False when it was already used. */
  async accept(db: Db, id: string) {
    const { count } = await db.adminInvite.updateMany({ where: { id, acceptedAt: null }, data: { acceptedAt: new Date() } })
    return count === 1
  }

  /** Accepted or expired more than a week ago. */
  async deleteFinished() {
    const before = new Date(Date.now() - 7 * 86_400_000)
    const { count } = await this.prisma.adminInvite.deleteMany({ where: { OR: [{ acceptedAt: { lt: before } }, { expiresAt: { lt: before } }] } })
    return count
  }
}
