import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

/** The only code that touches the EmailCode table. */
@Injectable()
export class EmailCodeRepository {
  constructor(private readonly prisma: PrismaService) {}

  sentSince(db: Db, email: string, since: Date) {
    return db.emailCode.findMany({ where: { email, createdAt: { gt: since } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } })
  }

  create(db: Db, data: { email: string; codeHash: string; expiresAt: Date }) {
    return db.emailCode.create({ data, select: { id: true } })
  }

  async delete(id: string) {
    await this.prisma.emailCode.deleteMany({ where: { id } })
  }

  /** Unexpired codes not yet entered, newest first. Emails can arrive late or out of order, so any of them counts. */
  liveUnverified(email: string, now: Date) {
    return this.prisma.emailCode.findMany({ where: { email, verifiedAt: null, expiresAt: { gt: now } }, orderBy: { createdAt: 'desc' } })
  }

  /** Counts a try before the code is compared, so parallel guesses can't get extra tries. */
  async takeAttempt(id: string, max: number) {
    const { count } = await this.prisma.emailCode.updateMany({ where: { id, attempts: { lt: max } }, data: { attempts: { increment: 1 } } })
    return count === 1
  }

  async markVerified(id: string) {
    const { count } = await this.prisma.emailCode.updateMany({ where: { id, verifiedAt: null }, data: { verifiedAt: new Date() } })
    return count === 1
  }

  async isUnused(id: string, email: string) {
    return (await this.prisma.emailCode.count({ where: { id, email, verifiedAt: { not: null }, usedAt: null } })) === 1
  }

  /** Older than a day: past every limit window and every proof's life. */
  async deleteOlderThanADay() {
    const { count } = await this.prisma.emailCode.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 86_400_000) } } })
    return count
  }

  /** Marks a proof used inside the caller's transaction. False when it was already used. */
  async use(db: Db, id: string, email: string) {
    const { count } = await db.emailCode.updateMany({ where: { id, email, verifiedAt: { not: null }, usedAt: null }, data: { usedAt: new Date() } })
    return count === 1
  }
}
