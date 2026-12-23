import { z } from 'zod'

export const checkoutSchema = z.object({ plan: z.enum(['SIX_MONTHS', 'ONE_YEAR']) }).strict()

/** Only the reference is read from a webhook; the outcome always comes from asking Chapa. */
export const chapaWebhookSchema = z.object({ tx_ref: z.string().uuid() })

export type CheckoutDto = z.infer<typeof checkoutSchema>
