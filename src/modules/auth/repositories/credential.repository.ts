import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

/** A PIN (app users) or a password (super admins), stored only as a hash. */
export type Secret = { pinHash: string } | { passwordHash: string }

/** The only code that touches the Credential table. */
@Injectable()
export class CredentialRepository {
  constructor(private readonly prisma: PrismaService) {}

  find(userId: string) {
    return this.prisma.credential.findUnique({ where: { userId }, select: { pinHash: true, passwordHash: true, failedSignIns: true } })
  }

  /** Sets the PIN or password, and clears wrong tries: a new secret also unlocks sign-in. */
  async set(db: Db, userId: string, secret: Secret) {
    await db.credential.upsert({ where: { userId }, create: { userId, ...secret }, update: { ...secret, failedSignIns: 0 } })
  }

  /** Counts a wrong-try slot in one statement, so parallel guesses can't get extra tries. Null when none are left. */
  async takeTry(userId: string, max: number) {
    const rows = await this.prisma.$queryRaw<{ failedSignIns: number }[]>`
      UPDATE "Credential" SET "failedSignIns" = "failedSignIns" + 1
      WHERE "userId" = ${userId}::uuid AND "failedSignIns" < ${max}
      RETURNING "failedSignIns"`
    return rows[0]?.failedSignIns ?? null
  }

  async clearTries(userId: string) {
    await this.prisma.credential.update({ where: { userId }, data: { failedSignIns: 0 } })
  }
}
