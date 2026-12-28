import { z } from 'zod'

const santim = (max: number) => z.number().int().min(100).max(max)

/** Only the fields sent change. Money is in santim (ETB 1 = 100). */
export const updateSettingsSchema = z
  .object({
    sixMonthsPriceSantim: santim(10_000_000),
    oneYearPriceSantim: santim(10_000_000),
    inviteRewardSantim: santim(1_000_000),
    youtubeRewardSantim: santim(1_000_000),
    youtubeChannelId: z.string().trim().regex(/^UC[\w-]{22}$/, 'Use the channel id, which starts with UC (24 characters).').nullable(),
    youtubeChannelName: z.string().trim().min(1).max(100).nullable(),
    adPoints: z.number().int().min(1).max(1_000),
    adsPerDay: z.number().int().min(0).max(100),
  })
  .partial()
  .strict()
  .refine((body) => Object.keys(body).length > 0, 'Send at least one setting to change.')

export type UpdateSettingsDto = z.infer<typeof updateSettingsSchema>
