import { z } from 'zod'

export const listUsersQuery = z.object({
  /** Part of a name or email, or of a phone number in any form (0911…, +251911…). */
  search: z.string().trim().min(1).max(80).optional(),
  /** `nextCursor` from the previous page. */
  cursor: z.string().uuid().optional(),
})

export const setStatusSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('suspended'), reason: z.string().trim().min(3, 'Say why, in a few words.').max(300) }),
  z.object({ status: z.literal('active') }),
])

export type ListUsersQuery = z.infer<typeof listUsersQuery>
export type SetStatusDto = z.infer<typeof setStatusSchema>
