import { z } from 'zod'
import { phoneSchema } from '../../../common/validation/phone'
import { CHARGE_METHODS } from '../../../core/chapa/chapa'

export const checkoutSchema = z.object({ plan: z.enum(['SIX_MONTHS', 'ONE_YEAR']) }).strict()

/** Paying in the app: the phone gets a prompt from telebirr, M-Pesa or CBE Birr. */
export const paySchema = z
  .object({
    plan: z.enum(['SIX_MONTHS', 'ONE_YEAR']),
    method: z.enum(CHARGE_METHODS),
    phone: phoneSchema,
    /** A new UUID per payment, made by the app before sending: sending it again returns the same payment. */
    requestKey: z.string().uuid(),
  })
  .strict()
  .superRefine(({ method, phone }, ctx) => {
    const safaricom = phone.startsWith('+2517')
    if ((method === 'mpesa') !== safaricom) {
      ctx.addIssue({ code: 'custom', path: ['phone'], message: method === 'mpesa' ? 'M-Pesa numbers start with 07.' : 'Use an Ethio telecom number that starts with 09.' })
    }
  })

/** Only the reference is read from a webhook; the outcome always comes from asking Chapa. */
export const chapaWebhookSchema = z.object({ tx_ref: z.string().uuid() })
/** A payout's webhook: only its reference is read, and only as a reason to ask Chapa. */
export const chapaPayoutWebhookSchema = z.object({ event: z.string().startsWith('payout.'), reference: z.string().uuid() })

export const listPaymentsQuery = z.object({
  status: z.enum(['pending', 'paid', 'failed']).optional(),
  /** One user's payments. */
  userId: z.string().uuid().optional(),
  /** `nextCursor` from the previous page. */
  cursor: z.string().uuid().optional(),
})

export type ListPaymentsQuery = z.infer<typeof listPaymentsQuery>
export type CheckoutDto = z.infer<typeof checkoutSchema>
export type PayDto = z.infer<typeof paySchema>
