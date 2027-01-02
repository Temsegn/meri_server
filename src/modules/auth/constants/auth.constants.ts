/** Emailed codes: 6 digits, 10 minutes (mail can be slow), 5 tries; one per minute and 5 per hour per address. */
export const CODE = { length: 6, ttlSeconds: 10 * 60, maxAttempts: 5, resendSeconds: 60, perHour: 5 } as const

/** How long a proven email may be used to register, reset the PIN or restore. */
export const PROOF_TTL_SECONDS = 15 * 60

/** Wrong PINs in a row before the PIN locks. Only a reset with an emailed code unlocks it. */
export const PIN_MAX_TRIES = 5

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60

/** A phone that lost the answer to a refresh may retry with its old token for this long. */
export const REFRESH_GRACE_MS = 2 * 60_000

/** Many phones share one carrier IP, so up to 1,000 a second per IP; per-address limits stop abuse. */
export const AUTH_RATE_LIMIT = { default: { limit: 1_000, ttl: 1_000 } }

export const TOKEN_PURPOSE = { access: 'access', emailProof: 'email-proof', adminChallenge: 'admin-challenge' } as const

/** Super admin sessions end after this; they sign in again with password and an emailed code. */
export const ADMIN_SESSION_HOURS = 12

/** A super admin who makes no request for this long is signed out. The dashboard uses the same limit. */
export const ADMIN_IDLE_MINUTES = 20

/** Wrong passwords in a row before an admin is locked out. Another super admin unlocks them by inviting them again. */
export const PASSWORD_MAX_TRIES = 5

/** Time between a correct password and entering the emailed code. */
export const ADMIN_CHALLENGE_TTL_SECONDS = 10 * 60

export const INVITE_TTL_HOURS = 48
/** A forgotten-password link: short-lived, and at most 3 emails an hour per admin. */
export const RESET_LINK = { ttlHours: 1, perHour: 3 } as const

/** Admin sign-in is rare; 20 a minute per IP is plenty and slows password guessing. */
export const ADMIN_RATE_LIMIT = { default: { limit: 20, ttl: 60_000 } }
