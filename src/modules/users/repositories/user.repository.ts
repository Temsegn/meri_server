import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

const publicFields = { id: true, name: true, phone: true, role: true, email: true } as const
/** Everything sign-in needs. Read through findCredentials, by the auth module only. */
const credentialFields = { ...publicFields, pinHash: true, passwordHash: true, failedSignIns: true } as const

/** The only code that touches the User table. */
@Injectable()
export class UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** With hashes and the try count: for signing in only. */
  findCredentials(where: { id: string } | { phone: string } | { email: string }) {
    return this.prisma.user.findUnique({ where, select: credentialFields })
  }

  create(db: Db, data: { phone: string; name: string; pinHash: string }) {
    return db.user.create({ data, select: publicFields })
  }

  createAdmin(db: Db, data: { email: string; phone: string; name: string; passwordHash: string }) {
    return db.user.create({ data: { ...data, role: 'SUPER_ADMIN' }, select: publicFields })
  }

  /** A re-invited admin: new password and phone, and sign-in unlocked. */
  resetAdmin(db: Db, id: string, data: { phone: string; name: string; passwordHash: string }) {
    return db.user.update({ where: { id }, data: { ...data, failedSignIns: 0 }, select: publicFields })
  }

  /** Counts a sign-in try in one statement, so parallel guesses can't get extra tries. Null when none are left. */
  async takeSignInTry(id: string, max: number) {
    const rows = await this.prisma.$queryRaw<{ failedSignIns: number }[]>`
      UPDATE "User" SET "failedSignIns" = "failedSignIns" + 1
      WHERE "id" = ${id}::uuid AND "failedSignIns" < ${max}
      RETURNING "failedSignIns"`
    return rows[0]?.failedSignIns ?? null
  }

  async clearSignInTries(id: string) {
    await this.prisma.user.update({ where: { id }, data: { failedSignIns: 0 } })
  }

  /** A new PIN or password also unlocks sign-in. */
  async setCredential(db: Db, id: string, credential: { pinHash: string } | { passwordHash: string }) {
    await db.user.update({ where: { id }, data: { ...credential, failedSignIns: 0 } })
  }
}
