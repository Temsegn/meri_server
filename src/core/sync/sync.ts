import { HttpStatus } from '@nestjs/common'
import { z } from 'zod'
import { AppError } from '../http/app-error'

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

/** A deletion as the phone sends it: just the key, the flag and when it happened. */
export const deletionFields = { deleted: z.literal(true), updatedAt: changedAtSchema }

/** One kind of change in a push: capped, and naming each record once. */
export const changeList = <T extends z.ZodTypeAny>(item: T, key: (change: z.infer<T>) => string, what: string) =>
  z
    .array(item)
    .max(SYNC_LIMITS.changes)
    .default([])
    .refine((list) => distinct(list, key), `Send each ${what} once.`)

/** All kinds of change in one push together stay under the cap. */
export function assertPushSize(...lists: unknown[][]) {
  const count = lists.reduce((sum, list) => sum + list.length, 0)
  if (count > SYNC_LIMITS.changes) {
    throw new AppError(HttpStatus.PAYLOAD_TOO_LARGE, 'TOO_MANY_CHANGES', `Send at most ${SYNC_LIMITS.changes} changes at a time.`)
  }
}

/** A table's changed rows, already shaped for the phone, each with its revision. */
export type Entries<V> = { revision: bigint; value: V }[]

export const entries = <R extends { revision: bigint }, V>(rows: R[], view: (row: R) => V): Entries<V> =>
  rows.map((row) => ({ revision: row.revision, value: view(row) }))

/**
 * One pull page across a module's tables, in revision order. Each table is read with one row more than a page, which
 * is enough to know the first page of all of them together and whether more follows.
 */
export function pullPage<T extends Record<string, unknown>>(since: number, tables: { [K in keyof T]: Entries<T[K]> }) {
  const ordered = Object.entries(tables as Record<string, Entries<unknown>>)
    .flatMap(([table, rows]) => rows.map((row) => ({ table, ...row })))
    .sort((a, b) => (a.revision < b.revision ? -1 : 1))
  const taken = ordered.slice(0, SYNC_LIMITS.page)
  const page = Object.fromEntries(Object.keys(tables).map((table) => [table, [] as unknown[]]))
  for (const row of taken) page[row.table].push(row.value)
  return {
    ...(page as { [K in keyof T]: T[K][] }),
    since: taken.length ? Number(taken[taken.length - 1].revision) : since,
    more: ordered.length > taken.length,
  }
}
