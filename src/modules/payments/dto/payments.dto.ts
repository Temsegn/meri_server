import { z } from 'zod'

export const checkoutSchema = z.object({ plan: z.enum(['SIX_MONTHS', 'ONE_YEAR']) }).strict()

/** Only the reference is read from a webhook; the outcome always comes from asking Chapa. */
export const chapaWebhookSchema = z.object({ tx_ref: z.string().uuid() })

export const listPaymentsQuery = z.object({
  status: z.enum(['pending', 'paid', 'failed']).optional(),
  /** One user's payments. */
  userId: z.string().uuid().optional(),
  /** `nextCursor` from the previous page. */
  cursor: z.string().uuid().optional(),
})

export type ListPaymentsQuery = z.infer<typeof listPaymentsQuery>
export type CheckoutDto = z.infer<typeof checkoutSchema>
