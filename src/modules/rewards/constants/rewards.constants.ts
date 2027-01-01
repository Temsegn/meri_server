import { randomInt } from 'node:crypto'

/** A new user has this long after signing up to say who invited them. */
export const CLAIM_DAYS = 7

/** Invite codes: a capital M and six digits, like M482915. Easy to read aloud and type on a phone. */
export const CODE_PATTERN = /^M\d{6}$/

/** A new code: M and six random digits from a secure source. Unique per user: the database refuses a taken one. */
export const newInviteCode = () => `M${String(randomInt(1_000_000)).padStart(6, '0')}`

/** A YouTube check must come back from Google within this time. */
export const YOUTUBE_STATE_MINUTES = 10
/** A channel's handle and picture are asked from YouTube again after this long. */
export const CHANNEL_DETAILS_DAYS = 7
/** How many verified users `GET /admin/youtube-channels/:id/subscribers` lists, newest first. */
export const SUBSCRIBERS_SIZE = 500
/** How many point entries `GET /rewards/ads` lists. */
export const POINTS_HISTORY_SIZE = 20
