import { z } from 'zod'
import { isDay } from '../../modules/synchronization/handlers/primitives'

const day = z.string().refine(isDay, 'Use YYYY-MM-DD.')

/** `?from=YYYY-MM-DD&to=YYYY-MM-DD`, both optional and inclusive. */
export const dateRangeQuery = z
  .object({ from: day.optional(), to: day.optional() })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: '"from" must be before "to".', path: ['from'] })
export type DateRange = z.infer<typeof dateRangeQuery>

export const inRange = (date: string | undefined, { from, to }: DateRange) => !!date && (!from || date >= from) && (!to || date <= to)
