import { z } from 'zod'

export const setStatusSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('suspended'), reason: z.string().trim().min(3, 'Say why, in a few words.').max(300) }),
  z.object({ status: z.literal('active') }),
])

export type SetStatusDto = z.infer<typeof setStatusSchema>
