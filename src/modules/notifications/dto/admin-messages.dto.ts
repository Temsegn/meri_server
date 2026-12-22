import { z } from 'zod'

export const sendMessageSchema = z.object({
  title: z.string().trim().min(1).max(80),
  body: z.string().trim().min(1).max(500),
  /** Only users with this app language; leave out for everyone. */
  language: z.enum(['en', 'am']).optional(),
})

export const listMessagesQuery = z.object({
  /** `nextCursor` from the previous page. */
  cursor: z.string().uuid().optional(),
})

export type SendMessageDto = z.infer<typeof sendMessageSchema>
export type ListMessagesQuery = z.infer<typeof listMessagesQuery>
