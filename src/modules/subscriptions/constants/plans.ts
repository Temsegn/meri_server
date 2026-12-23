import type { PremiumPlan } from '@prisma/client'

/** The Premium plans. Prices are set here, on the server, never by the app. */
export const PLANS: Record<PremiumPlan, { months: number; priceSantim: number }> = {
  SIX_MONTHS: { months: 6, priceSantim: 38_000 },
  ONE_YEAR: { months: 12, priceSantim: 60_000 },
}

/** How many past periods `GET /subscriptions/me` lists. */
export const HISTORY_SIZE = 20

export const NOTICES = {
  /** Users hear this many days before Premium ends. */
  daysBefore: 3,
  /** A run that ended longer ago than this is never announced (e.g. after the job was down for a long time). */
  endedWithinDays: 7,
  everyMs: 3_600_000,
  batch: 500,
} as const
