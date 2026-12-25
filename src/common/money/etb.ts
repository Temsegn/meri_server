import { z } from 'zod'

/** Money is kept in santim (1 ETB = 100 santim) as whole numbers, so sums never pick up floating-point errors. */
export const toEtb = (santim: number) => santim / 100

/** An amount the user enters, in santim: more than zero, at most 100 billion birr. */
export const santimSchema = z.number().int('Send whole santim.').min(1).max(10_000_000_000_000)
