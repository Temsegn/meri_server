import { z } from 'zod'
import { CODE_ALPHABET, CODE_LENGTH } from '../constants/rewards.constants'

export const claimInviteSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`), 'Enter the 7-character invite code.'),
  })
  .strict()

export type ClaimInviteDto = z.infer<typeof claimInviteSchema>

/** The Gmail address the user will sign in with; the Google account must match it. */
export const startYoutubeSchema = z.object({ email: z.string().trim().toLowerCase().email('Enter your Gmail address.').max(254) }).strict()

export type StartYoutubeDto = z.infer<typeof startYoutubeSchema>

/** What Google adds to the callback URL. */
export const youtubeCallbackSchema = z.object({ state: z.string().max(200).optional(), code: z.string().max(2_000).optional(), error: z.string().max(200).optional() })

export type YoutubeCallbackDto = z.infer<typeof youtubeCallbackSchema>
