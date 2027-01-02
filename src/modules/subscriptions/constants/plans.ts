/** What a super admin may set for a plan. Prices are on the server, never sent by the app. */
export const PLAN_LIMITS = { name: 30, months: 36, minSantim: 100, maxSantim: 10_000_000 } as const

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
