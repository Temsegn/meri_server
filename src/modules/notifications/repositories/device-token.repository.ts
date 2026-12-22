import { Injectable } from '@nestjs/common'
import type { Platform } from '@prisma/client'
import type { Db } from '../../../core/database/db'

/** The only code that touches the DeviceToken table. */
@Injectable()
export class DeviceTokenRepository {
  /** A phone's token belongs to one sign-in at a time: whoever signed in on the phone last. */
  async release(db: Db, token: string, keepSessionId: string) {
    await db.deviceToken.deleteMany({ where: { token, sessionId: { not: keepSessionId } } })
  }

  async save(db: Db, data: { sessionId: string; userId: string; token: string; platform: Platform }) {
    await db.deviceToken.upsert({ where: { sessionId: data.sessionId }, create: data, update: { token: data.token, platform: data.platform } })
  }
}
