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

export type RegisterDeviceDto = z.infer<typeof registerDeviceSchema>
export type ListNotificationsQuery = z.infer<typeof listNotificationsQuery>
