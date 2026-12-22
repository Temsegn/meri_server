import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

export const publicUserFields = { id: true, name: true, phone: true, role: true } as const

/** The only code that touches the User table. */
@Injectable()
export class UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByPhone(phone: string) {
    return this.prisma.user.findUnique({ where: { phone }, select: { ...publicUserFields, pinHash: true, pinFailures: true } })
  }

  findById(id: string) {
    return this.prisma.user.findUnique({ where: { id }, select: { ...publicUserFields, pinHash: true } })
  }

  create(db: Db, data: { phone: string; name: string; pinHash: string }) {
    return db.user.create({ data, select: publicUserFields })
  }

  /** Counts a PIN try in one statement, so parallel guesses can't get extra tries. Null when none are left. */
  async takePinTry(id: string, max: number) {
    const rows = await this.prisma.$queryRaw<{ pinFailures: number }[]>`
      UPDATE "User" SET "pinFailures" = "pinFailures" + 1
      WHERE "id" = ${id}::uuid AND "pinFailures" < ${max}
      RETURNING "pinFailures"`
    return rows[0]?.pinFailures ?? null
  }

  /** A new PIN also unlocks a locked one. */
  async setPin(db: Db, id: string, pinHash: string) {
    await db.user.update({ where: { id }, data: { pinHash, pinFailures: 0 } })
  }

  async clearPinTries(id: string) {
    await this.prisma.user.update({ where: { id }, data: { pinFailures: 0 } })
  }
}
