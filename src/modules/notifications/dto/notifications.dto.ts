import { z } from 'zod'

export const registerDeviceSchema = z.object({
  /** The push token the phone got from the push service. */
  token: z.string().trim().min(20).max(4_096),
  platform: z.enum(['android', 'ios']),
})

export const listNotificationsQuery = z.object({
  /** `nextCursor` from the previous page. */
  cursor: z.string().uuid().optional(),
})

/** Only the kinds to change. Security alerts can't be turned off, so `security` is refused. */
export const updateSettingsSchema = z
  .object({ message: z.boolean(), payment: z.boolean(), withdrawal: z.boolean(), reward: z.boolean() })
  .partial()
  .strict()
  .refine((changes) => Object.keys(changes).length > 0, 'Send at least one setting to change.')

export type UpdateSettingsDto = z.infer<typeof updateSettingsSchema>
export type RegisterDeviceDto = z.infer<typeof registerDeviceSchema>
export type ListNotificationsQuery = z.infer<typeof listNotificationsQuery>
