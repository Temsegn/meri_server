import { z } from 'zod'

export const sendMessageSchema = z
  .object({
    title: z.string().trim().min(1).max(80),
    body: z.string().trim().min(1).max(500),
    /** At the top of the phone, covering Meri, or only inside Meri. */
    kind: z.enum(['phone', 'full', 'app']).default('phone'),
    /** Only users with this app language. Leave out both this and `userIds` for everyone. */
    language: z.enum(['en', 'am']).optional(),
    /** Only these users. */
    userIds: z.array(z.string().uuid()).min(1).max(200).optional(),
  })
  .refine((message) => !(message.language && message.userIds), { message: 'Choose a language or people, not both.', path: ['userIds'] })

export const listMessagesQuery = z.object({
  /** `nextCursor` from the previous page. */
  cursor: z.string().uuid().optional(),
})

export type SendMessageDto = z.infer<typeof sendMessageSchema>
export type ListMessagesQuery = z.infer<typeof listMessagesQuery>
