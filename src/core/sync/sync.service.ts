import { HttpStatus, Injectable } from '@nestjs/common'
import type { Db } from '../database/db'
import { lock } from '../database/locks'
import { PrismaService } from '../database/prisma.service'
import { AppError } from '../http/app-error'

/**
 * Shared sync mechanics, no business rules. Every synced table takes its `revision` from one Postgres sequence
 * (`sync_revision`, set by a trigger on every write), so one number orders all of a user's changes across tables.
 */
@Injectable()
export class SyncService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * One push per user and module at a time. Without it, a push that took a lower revision could commit after a pull
   * had already moved past it, and that change would never reach the user's other phones.
   */
  lockUser(tx: Db, scope: string, userId: string) {
    return lock(tx, `sync:${scope}:${userId}`)
  }

  /** A cursor from before deleted records were removed can't be trusted to see those deletions. */
  async assertFresh(scope: string, since: number) {
    if (!since) return
    const pruned = await this.prisma.syncWatermark.findUnique({ where: { scope }, select: { revision: true } })
    if (pruned && since < Number(pruned.revision)) {
      throw new AppError(HttpStatus.CONFLICT, 'RESYNC_REQUIRED', 'This device was away too long. Download everything again (since=0).')
    }
  }

  /** Called after removing old deleted records, with the highest revision removed. */
  async raiseWatermark(tx: Db, scope: string, revision: bigint) {
    await tx.$executeRaw`
      INSERT INTO "SyncWatermark" (scope, revision) VALUES (${scope}, ${revision})
      ON CONFLICT (scope) DO UPDATE SET revision = GREATEST("SyncWatermark".revision, EXCLUDED.revision)`
  }
}
