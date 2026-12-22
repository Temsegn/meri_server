/** SMS codes: 6 digits, 5 minutes, 5 tries; one per minute and 5 per hour per number. */
export const CODE = { length: 6, ttlSeconds: 5 * 60, maxAttempts: 5, resendSeconds: 60, perHour: 5 } as const

/** How long a proven phone number may be used to register or sign in. */
export const PROOF_TTL_SECONDS = 15 * 60

/** Wrong PINs in a row before the PIN locks. Only a reset by SMS unlocks it. */
export const PIN_MAX_TRIES = 5

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60

/** A phone that lost the answer to a refresh may retry with its old token for this long. */
export const REFRESH_GRACE_MS = 2 * 60_000

/** Many phones share one carrier IP, so up to 1,000 a second per IP; per-number limits stop abuse. */
export const AUTH_RATE_LIMIT = { default: { limit: 1_000, ttl: 1_000 } }

export const TOKEN_PURPOSE = { access: 'access', phoneProof: 'phone-proof', adminChallenge: 'admin-challenge' } as const

/** Super admin sessions end after this; they sign in again with password and SMS. */
export const ADMIN_SESSION_HOURS = 12

/** Wrong passwords in a row before an admin is locked out. Another super admin unlocks them by inviting them again. */
export const PASSWORD_MAX_TRIES = 5

/** Time between a correct password and entering the SMS code. */
export const ADMIN_CHALLENGE_TTL_SECONDS = 10 * 60

export const INVITE_TTL_HOURS = 48
/** A forgotten-password link: short-lived, and at most one email a minute per address. */
export const RESET_LINK = { ttlHours: 1, resendSeconds: 60 } as const

/** Admin sign-in is rare; 20 a minute per IP is plenty and slows password guessing. */
export const ADMIN_RATE_LIMIT = { default: { limit: 20, ttl: 60_000 } }
