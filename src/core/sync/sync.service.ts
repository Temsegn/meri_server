import { HttpStatus, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import type { Db } from '../database/db'
import { lock } from '../database/locks'
import { PrismaService } from '../database/prisma.service'
import { AppError } from '../http/app-error'
import { SYNC_LIMITS } from './sync'

const DAY_MS = 86_400_000
/** Deleted rows removed per table in one statement. */
export const PRUNE_BATCH = 5_000

/** Removes up to PRUNE_BATCH of one table's deleted rows older than `before`; the highest revision removed, or null when none were. */
export type Pruner = (tx: Db, before: Date) => Promise<bigint | null>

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

  /**
   * Removes deleted records once every phone had time to learn about them, and raises the scope's watermark in the
   * same transaction, so a phone that was away longer is told to download everything again instead of missing a
   * deletion. Pruners run in order: children before parents, so a cascade can't remove rows without counting them.
   * Returns the highest revision removed, or null when there was nothing to remove.
   */
  async pruneDeleted(scope: string, pruners: Pruner[]) {
    const before = new Date(Date.now() - SYNC_LIMITS.keepDeletedDays * DAY_MS)
    let highest: bigint | null = null
    // Batch by batch, each in its own short transaction, so a large backlog never holds locks or a connection for long.
    for (;;) {
      const top = await this.prisma.$transaction(async (tx) => {
        let batchTop: bigint | null = null
        for (const prune of pruners) {
          const removed = await prune(tx, before)
          if (removed !== null && (batchTop === null || removed > batchTop)) batchTop = removed
        }
        if (batchTop !== null) await this.raiseWatermark(tx, scope, batchTop)
        return batchTop
      })
      if (top === null) return highest
      if (highest === null || top > highest) highest = top
    }
  }

  private async raiseWatermark(tx: Db, scope: string, revision: bigint) {
    await tx.$executeRaw`
      INSERT INTO "SyncWatermark" (scope, revision) VALUES (${scope}, ${revision})
      ON CONFLICT (scope) DO UPDATE SET revision = GREATEST("SyncWatermark".revision, EXCLUDED.revision)`
  }
}

/**
 * Deletes a synced table's old deleted rows. Called only by that table's own repository, with its table name as a
 * constant in code (never user input).
 */
export async function deleteTombstones(db: Db, table: string, before: Date) {
  const name = Prisma.raw(`"${table}"`)
  const [row] = await db.$queryRaw<{ top: bigint | null }[]>(
    Prisma.sql`WITH gone AS (
      DELETE FROM ${name} WHERE ctid = ANY (ARRAY(SELECT ctid FROM ${name} WHERE "deletedAt" < ${before} LIMIT ${PRUNE_BATCH}))
      RETURNING revision
    ) SELECT max(revision) AS top FROM gone`,
  )
  return row.top
}
