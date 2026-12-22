import type { Prisma } from '@prisma/client'

/** The Prisma client or an open transaction: repositories take either, so services decide what shares a transaction. */
export type Db = Prisma.TransactionClient
