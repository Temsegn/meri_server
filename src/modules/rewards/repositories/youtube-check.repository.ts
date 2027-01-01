import { Injectable } from '@nestjs/common'
import type { YoutubeCheckStatus } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

/** The only code that touches the YoutubeCheck table. */
@Injectable()
export class YoutubeCheckRepository {
  constructor(private readonly prisma: PrismaService) {}

  find(userId: string, channelId: string, db: Db = this.prisma) {
    return db.youtubeCheck.findUnique({ where: { userId_channelId: { userId, channelId } } })
  }

  /** All of a user's checks, one for each channel. */
  ofUser(userId: string) {
    return this.prisma.youtubeCheck.findMany({ where: { userId } })
  }

  /** How many users were verified and paid, by channel. */
  async verifiedCounts() {
    const rows = await this.prisma.youtubeCheck.groupBy({ by: ['channelId'], where: { rewardedAt: { not: null } }, _count: true })
    return new Map(rows.map((row) => [row.channelId, row._count]))
  }

  verified(channelId: string, take: number) {
    return this.prisma.youtubeCheck.findMany({
      where: { channelId, rewardedAt: { not: null } },
      orderBy: { rewardedAt: 'desc' },
      take,
      select: { userId: true, email: true, rewardSantim: true, rewardedAt: true },
    })
  }

  /** A new check replaces any unfinished one: only the latest state works. */
  start(userId: string, channelId: string, data: { stateHash: string; stateExpiresAt: Date }) {
    return this.prisma.youtubeCheck.upsert({
      where: { userId_channelId: { userId, channelId } },
      create: { userId, channelId, ...data },
      update: { ...data, status: 'pending' },
    })
  }

  /** Uses up a state, once: returns the check only to the first caller, and only before it expires. */
  async takeState(stateHash: string) {
    const check = await this.prisma.youtubeCheck.findUnique({ where: { stateHash } })
    if (!check) return null
    const { count } = await this.prisma.youtubeCheck.updateMany({ where: { stateHash, stateExpiresAt: { gt: new Date() } }, data: { stateHash: null, stateExpiresAt: null } })
    return count === 1 ? check : null
  }

  /** The Google account they signed in with. */
  signedIn(userId: string, channelId: string, email: string) {
    return this.prisma.youtubeCheck.update({ where: { userId_channelId: { userId, channelId } }, data: { email } })
  }

  finish(userId: string, channelId: string, status: YoutubeCheckStatus, db: Db = this.prisma) {
    return db.youtubeCheck.update({ where: { userId_channelId: { userId, channelId } }, data: { status, checkedAt: new Date() } })
  }

  /** Fails with a unique violation when this Google account already earned the reward for this channel. */
  rewarded(db: Db, userId: string, channelId: string, data: { googleId: string; rewardSantim: number }) {
    const now = new Date()
    return db.youtubeCheck.update({ where: { userId_channelId: { userId, channelId } }, data: { ...data, status: 'subscribed', checkedAt: now, rewardedAt: now } })
  }

  /** A user's paid YouTube rewards, for checking wallet entries. */
  paid(db: Db, userId: string) {
    return db.youtubeCheck.findMany({ where: { userId, rewardedAt: { not: null } }, select: { channelId: true, rewardSantim: true } })
  }
}
