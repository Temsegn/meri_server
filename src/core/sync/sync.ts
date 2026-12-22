import { z } from 'zod'

/** Limits shared by every module that syncs. */
export const SYNC_LIMITS = {
  /** Records in one pull answer. */
  page: 500,
  /** Changes in one push: keeps a push inside the 100 KB body limit. */
  changes: 100,
  /** Deleted records are kept this long so offline phones learn about them; older cursors must download again. */
  keepDeletedDays: 90,
} as const

export const sinceQuery = z.object({
  /** `since` from the previous pull; leave out (or 0) to download everything. */
  since: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
})

/**
 * When a change was made on the phone. A clock set ahead is capped at the server's time, so a wrong clock can't make
 * one device win every conflict for ever.
 */
export const changedAtSchema = z
  .string()
  .datetime({ offset: true })
  .transform((value) => {
    const at = new Date(value)
    const now = new Date()
    return at > now ? now : at
  })

/** A record as stored: whose it is, when it last changed on a phone, and whether it is deleted. */
export type Stored = { userId: string; updatedAt: Date; deletedAt: Date | null }

/**
 * What to do with one incoming change, by the shared rules: someone else's record is never touched (and never
 * revealed), the newer change wins, and a deletion is final unless `revivable` (records keyed by meaning, such as
 * "this habit on this day", come back when written again).
 */
export function decide(change: { updatedAt: Date; deleted: boolean }, stored: Stored | undefined, userId: string, revivable = false) {
  if (!stored) return change.deleted ? 'skip' : 'create'
  if (stored.userId !== userId) return 'skip'
  if (stored.deletedAt && !revivable) return 'skip'
  return stored.updatedAt < change.updatedAt ? 'update' : 'skip'
}

/** True when every key appears once; a push naming one record twice is ambiguous. */
export const distinct = <T>(items: T[], key: (item: T) => string) => new Set(items.map(key)).size === items.length
