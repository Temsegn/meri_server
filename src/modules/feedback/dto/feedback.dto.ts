import { z } from 'zod'

const kind = z.enum(['problem', 'idea', 'thanks'])

export const sendFeedbackSchema = z.object({ kind, text: z.string().trim().min(3, 'Write a few words.').max(2_000) }).strict()

export const listFeedbackQuery = z
  .object({
    /** `new`: nobody answered it or marked it done yet. */
    status: z.enum(['new', 'done']).optional(),
    kind: kind.optional(),
    /** `nextCursor` from the previous page. */
    cursor: z.string().uuid().optional(),
  })
  .strict()

export const replySchema = z.object({ message: z.string().trim().min(1, 'Write a reply.').max(500) }).strict()
export const feedbackStatusSchema = z.object({ done: z.boolean() }).strict()

export type SendFeedbackDto = z.infer<typeof sendFeedbackSchema>
export type ListFeedbackQuery = z.infer<typeof listFeedbackQuery>
export type ReplyDto = z.infer<typeof replySchema>
export type FeedbackStatusDto = z.infer<typeof feedbackStatusSchema>
