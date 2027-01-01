import { z } from 'zod'

const santim = (max: number) => z.number().int().min(100).max(max)

/** Only the fields sent change. Money is in santim (ETB 1 = 100). */
export const updateSettingsSchema = z
  .object({
    sixMonthsPriceSantim: santim(10_000_000),
    oneYearPriceSantim: santim(10_000_000),
    inviteRewardSantim: santim(1_000_000),
    youtubeRewardSantim: santim(1_000_000),
    adPoints: z.number().int().min(1).max(1_000),
    adsPerDay: z.number().int().min(0).max(100),
    adsEnabled: z.boolean(),
    youtubeEnabled: z.boolean(),
    invitesEnabled: z.boolean(),
    withdrawalsEnabled: z.boolean(),
    aiEnabled: z.boolean(),
    /** In total, not every day. */
    aiFreeAsks: z.number().int().min(0).max(1_000),
    aiPremiumPerDay: z.number().int().min(0).max(1_000),
    /** null: no monthly limit. */
    aiPremiumPerMonth: z.number().int().min(0).max(31_000).nullable(),
  })
  .partial()
  .strict()
  .refine((body) => Object.keys(body).length > 0, 'Send at least one setting to change.')

export type UpdateSettingsDto = z.infer<typeof updateSettingsSchema>
