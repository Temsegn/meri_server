import type { PremiumPlan } from '@prisma/client'

/** The Premium plans' lengths. Prices are on the server, set by super admins in the settings, never by the app. */
export const PLANS: Record<PremiumPlan, { months: number; price: 'sixMonthsPriceSantim' | 'oneYearPriceSantim' }> = {
  SIX_MONTHS: { months: 6, price: 'sixMonthsPriceSantim' },
  ONE_YEAR: { months: 12, price: 'oneYearPriceSantim' },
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
