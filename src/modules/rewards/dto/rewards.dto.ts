import { z } from 'zod'
import { CODE_PATTERN } from '../constants/rewards.constants'

export const claimInviteSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(CODE_PATTERN, 'Enter the invite code, like M482915.'),
  })
  .strict()

export type ClaimInviteDto = z.infer<typeof claimInviteSchema>

export const channelIdSchema = z.string().trim().regex(/^UC[\w-]{22}$/, 'Use the channel id, which starts with UC (24 characters).')

/** A super admin adds or changes a channel: the whole of it is sent. */
export const saveChannelSchema = z
  .object({ name: z.string().trim().min(1).max(100), active: z.boolean().default(true), position: z.number().int().min(0).max(1_000).default(0) })
  .strict()

export type SaveChannelDto = z.infer<typeof saveChannelSchema>

/** The channel followed, and the Gmail address the user will sign in with; the Google account must match it. */
export const startYoutubeSchema = z.object({ channelId: channelIdSchema, email: z.string().trim().toLowerCase().email('Enter your Gmail address.').max(254) }).strict()

export type StartYoutubeDto = z.infer<typeof startYoutubeSchema>

/** What Google adds to the callback URL. */
export const youtubeCallbackSchema = z.object({ state: z.string().max(200).optional(), code: z.string().max(2_000).optional(), error: z.string().max(200).optional() })

export type YoutubeCallbackDto = z.infer<typeof youtubeCallbackSchema>
