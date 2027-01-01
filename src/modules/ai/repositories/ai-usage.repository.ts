import { Injectable } from '@nestjs/common'
import type { AiUsageKind } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

/** The only code that touches the AiUsage table. */
@Injectable()
export class AiUsageRepository {
  constructor(private readonly prisma: PrismaService) {}

  count(userId: string, kind: AiUsageKind, since?: Date, db: Db = this.prisma) {
    return db.aiUsage.count({ where: { userId, kind, ...(since ? { createdAt: { gte: since } } : {}) } })
  }

  async add(db: Db, userId: string, kind: AiUsageKind) {
    return (await db.aiUsage.create({ data: { userId, kind }, select: { id: true } })).id
  }

  async finish(id: string, tokens: { inputTokens: number; outputTokens: number }) {
    await this.prisma.aiUsage.updateMany({ where: { id }, data: tokens })
  }

  async remove(id: string) {
    await this.prisma.aiUsage.deleteMany({ where: { id } })
  }
}
