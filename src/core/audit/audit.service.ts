import { Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import type { Db } from '../database/db'
import { PrismaService } from '../database/prisma.service'

/** Who did what to whom, and when. Rows are only ever added. */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Pass the change's transaction when there is one, so a change is never saved without its log row. */
  async record(entry: { actorId: string; action: string; targetId?: string; detail?: Prisma.InputJsonObject }, db: Db = this.prisma) {
    await db.auditLog.create({ data: entry })
  }
}
