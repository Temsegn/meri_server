import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

/** The only code that touches the PhoneCode table. */
@Injectable()
export class PhoneCodeRepository {
  constructor(private readonly prisma: PrismaService) {}

  sentSince(db: Db, phone: string, since: Date) {
    return db.phoneCode.findMany({ where: { phone, createdAt: { gt: since } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } })
  }

  create(db: Db, data: { phone: string; codeHash: string; expiresAt: Date }) {
    return db.phoneCode.create({ data, select: { id: true } })
  }

  async delete(id: string) {
    await this.prisma.phoneCode.delete({ where: { id } })
  }

  latestUnverified(phone: string) {
    return this.prisma.phoneCode.findFirst({ where: { phone, verifiedAt: null }, orderBy: { createdAt: 'desc' } })
  }

  /** Counts a try before the code is compared, so parallel guesses can't get extra tries. */
  async takeAttempt(id: string, max: number) {
    const { count } = await this.prisma.phoneCode.updateMany({ where: { id, attempts: { lt: max } }, data: { attempts: { increment: 1 } } })
    return count === 1
  }

  async markVerified(id: string) {
    const { count } = await this.prisma.phoneCode.updateMany({ where: { id, verifiedAt: null }, data: { verifiedAt: new Date() } })
    return count === 1
  }

  async isUnused(id: string, phone: string) {
    return (await this.prisma.phoneCode.count({ where: { id, phone, verifiedAt: { not: null }, usedAt: null } })) === 1
  }

  /** Older than a day: past every limit window and every proof's life. */
  async deleteOlderThanADay() {
    const { count } = await this.prisma.phoneCode.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 86_400_000) } } })
    return count
  }

  /** Marks a proof used inside the caller's transaction. False when it was already used. */
  async use(db: Db, id: string, phone: string) {
    const { count } = await db.phoneCode.updateMany({ where: { id, phone, verifiedAt: { not: null }, usedAt: null }, data: { usedAt: new Date() } })
    return count === 1
  }
}
