import type { Prisma } from '@prisma/client'

/** Holds a lock on `key` until the transaction ends; other transactions asking for the same key wait their turn. */
export async function lock(tx: Prisma.TransactionClient, key: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`
}
