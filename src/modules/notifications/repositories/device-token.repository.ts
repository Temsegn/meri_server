import { Injectable } from '@nestjs/common'
import type { Platform } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

/** The only code that touches the DeviceToken table. */
@Injectable()
export class DeviceTokenRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** A phone's token belongs to one sign-in at a time: whoever signed in on the phone last. */
  async release(db: Db, token: string, keepSessionId: string) {
    await db.deviceToken.deleteMany({ where: { token, sessionId: { not: keepSessionId } } })
  }

  async save(db: Db, data: { sessionId: string; userId: string; token: string; platform: Platform }) {
    await db.deviceToken.upsert({ where: { sessionId: data.sessionId }, create: data, update: { token: data.token, platform: data.platform } })
  }

  /** The sign-ins of a user that have a device to push to. */
  async sessionsOf(db: Db, userId: string, exceptSessionId?: string) {
    const rows = await db.deviceToken.findMany({ where: { userId, sessionId: { not: exceptSessionId } }, select: { sessionId: true } })
    return rows.map((row) => row.sessionId)
  }

  find(sessionId: string) {
    return this.prisma.deviceToken.findUnique({ where: { sessionId }, select: { sessionId: true, userId: true, token: true } })
  }

  /** Only if the token is still the one that failed: the phone may have sent a fresh one meanwhile. */
  async forget(sessionId: string, token: string) {
    await this.prisma.deviceToken.deleteMany({ where: { sessionId, token } })
  }
}
