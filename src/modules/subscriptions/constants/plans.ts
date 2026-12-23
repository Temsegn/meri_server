import type { PremiumPlan } from '@prisma/client'

/** The Premium plans. Prices are set here, on the server, never by the app. */
export const PLANS: Record<PremiumPlan, { months: number; priceSantim: number }> = {
  SIX_MONTHS: { months: 6, priceSantim: 38_000 },
  ONE_YEAR: { months: 12, priceSantim: 60_000 },
}

/** How many past periods `GET /subscriptions/me` lists. */
export const HISTORY_SIZE = 20
