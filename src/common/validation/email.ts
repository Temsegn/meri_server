import { z } from 'zod'

/** An email address, trimmed and lower-cased so one inbox is always one account. */
export const emailSchema = z.string().trim().toLowerCase().max(200).email('Enter a valid email address.')
