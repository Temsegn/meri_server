import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

export type VaultBlob = { iterations: number; salt: string; iv: string; data: string; updatedAt: Date }

/** The only code that touches the Vault table: one row per user, keyed by userId. */
@Injectable()
export class VaultRepository {
  constructor(private readonly prisma: PrismaService) {}

  stored(db: Db, userId: string) {
    return db.vault.findUnique({ where: { userId }, select: { userId: true, updatedAt: true, deletedAt: true } })
  }

  async save(db: Db, userId: string, blob: VaultBlob) {
    const data = { ...blob, deletedAt: null }
    await db.vault.upsert({ where: { userId }, create: { userId, ...data }, update: data })
  }

  /** The ciphertext goes at once; the row stays so the other phones learn the vault was removed. */
  async remove(db: Db, userId: string, updatedAt: Date) {
    await db.vault.update({ where: { userId }, data: { iterations: null, salt: null, iv: null, data: null, updatedAt, deletedAt: new Date() } })
  }

  changedSince(userId: string, since: number) {
    return this.prisma.vault.findMany({
      where: { userId, revision: { gt: since } },
      select: { iterations: true, salt: true, iv: true, data: true, updatedAt: true, revision: true, deletedAt: true },
    })
  }
}
