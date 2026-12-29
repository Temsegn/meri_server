import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

/** The only code that touches the Invitation table. */
@Injectable()
export class InvitationRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Returns whether it was saved: false if this user already named who invited them. */
  async create(invitedId: string, inviterId: string) {
    const { count } = await this.prisma.invitation.createMany({ data: [{ invitedId, inviterId }], skipDuplicates: true })
    return count === 1
  }

  async counts(inviterId: string) {
    const [invited, rewarded] = await Promise.all([
      this.prisma.invitation.count({ where: { inviterId } }),
      this.prisma.invitation.count({ where: { inviterId, rewardedAt: { not: null } } }),
    ])
    return { invited, rewarded }
  }

  /** Marks the invitation rewarded with its amount, once; returns the inviter only to the call that marked it. */
  async markRewarded(db: Db, invitedId: string, rewardSantim: number) {
    const invitation = await db.invitation.findUnique({ where: { invitedId }, select: { inviterId: true } })
    if (!invitation) return null
    const { count } = await db.invitation.updateMany({ where: { invitedId, rewardedAt: null }, data: { rewardedAt: new Date(), rewardSantim } })
    return count === 1 ? invitation.inviterId : null
  }

  /** Rewarded invitations by invited user, for checking wallet entries. */
  paid(db: Db, invitedIds: string[]) {
    return db.invitation.findMany({ where: { invitedId: { in: invitedIds }, rewardedAt: { not: null } }, select: { invitedId: true, inviterId: true, rewardSantim: true } })
  }
}
