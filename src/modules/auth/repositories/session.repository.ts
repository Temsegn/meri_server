import { Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { ADMIN_IDLE_MINUTES } from '../constants/auth.constants'

/** Not signed out. Super admin sessions, the only ones with an end, must also be before it and recently used. */
const live = (): Prisma.SessionWhereInput => ({
  revokedAt: null,
  OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() }, lastUsedAt: { gt: new Date(Date.now() - ADMIN_IDLE_MINUTES * 60_000) } }],
})

/** The only code that touches the Session table. */
@Injectable()
export class SessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(db: Db, data: { userId: string; device: string; refreshHash: string; expiresAt?: Date }) {
    return db.session.create({ data, select: { id: true } })
  }

  /** Swaps the current refresh token for a new one in one statement; null when the token isn't current. */
  async rotate(currentHash: string, nextHash: string) {
    const { count } = await this.prisma.session.updateMany({
      where: { refreshHash: currentHash, ...live() },
      data: { refreshHash: nextHash, previousRefreshHash: currentHash, rotatedAt: new Date(), lastUsedAt: new Date() },
    })
    return count === 1 ? this.prisma.session.findUnique({ where: { refreshHash: nextHash }, select: { id: true, userId: true } }) : null
  }

  /** The live session whose token before the last rotation was this one. */
  findLiveByPreviousHash(previousHash: string) {
    return this.prisma.session.findFirst({ where: { previousRefreshHash: previousHash, ...live() }, select: { id: true, rotatedAt: true } })
  }

  /** A retry with the previous token: a new current token; the grace window stays where it was. */
  replaceCurrent(id: string, nextHash: string) {
    return this.prisma.session.update({ where: { id }, data: { refreshHash: nextHash, lastUsedAt: new Date() }, select: { id: true, userId: true } })
  }

  listLive(userId: string) {
    return this.prisma.session.findMany({
      where: { userId, ...live() },
      orderBy: { lastUsedAt: 'desc' },
      take: 50,
      select: { id: true, device: true, createdAt: true, lastUsedAt: true },
    })
  }

  /** Only the user's own session. False when there is none to end. */
  async revokeOwned(id: string, userId: string) {
    const { count } = await this.prisma.session.updateMany({ where: { id, userId, revokedAt: null }, data: { revokedAt: new Date() } })
    return count === 1
  }

  /** Every live session of the user, except `keepId` when given. */
  async revokeAll(db: Db, userId: string, keepId?: string) {
    await db.session.updateMany({ where: { userId, revokedAt: null, ...(keepId ? { id: { not: keepId } } : {}) }, data: { revokedAt: new Date() } })
  }

  /** Signed out or ended more than `days` ago: nothing will ever read them again. */
  async deleteEndedBefore(days: number) {
    const before = new Date(Date.now() - days * 86_400_000)
    const { count } = await this.prisma.session.deleteMany({ where: { OR: [{ revokedAt: { lt: before } }, { expiresAt: { lt: before } }] } })
    return count
  }

  async revoke(id: string) {
    await this.prisma.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } })
  }

  /** Notes that a live session is in use, at most twice a minute. */
  async touch(id: string) {
    await this.prisma.session.updateMany({ where: { id, lastUsedAt: { lt: new Date(Date.now() - 30_000) }, ...live() }, data: { lastUsedAt: new Date() } })
  }

  async isLive(id: string, userId: string) {
    return (await this.prisma.session.count({ where: { id, userId, ...live() } })) === 1
  }
}
