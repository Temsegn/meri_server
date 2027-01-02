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

/** A new channel, by what YouTube shows: its @handle, its link, or its id. */
export const addChannelSchema = z.object({ name: z.string().trim().min(1, 'Write the channel name.').max(100), link: z.string().trim().min(1).max(200) }).strict()

/** Every channel's id, in the order the app shows them. */
export const orderChannelsSchema = z.object({ ids: z.array(channelIdSchema).min(1).max(200) }).strict()

export type AddChannelDto = z.infer<typeof addChannelSchema>
export type OrderChannelsDto = z.infer<typeof orderChannelsSchema>

/** The channel to check. Any Google account can be used: the user chooses it on Google's page. */
export const startYoutubeSchema = z.object({ channelId: channelIdSchema }).strict()

export type StartYoutubeDto = z.infer<typeof startYoutubeSchema>

/** What Google adds to the callback URL. */
export const youtubeCallbackSchema = z.object({ state: z.string().max(200).optional(), code: z.string().max(2_000).optional(), error: z.string().max(200).optional() })

export type YoutubeCallbackDto = z.infer<typeof youtubeCallbackSchema>
