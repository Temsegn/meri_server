import { z } from 'zod'
import { WITHDRAWAL_LIMITS } from '../constants/wallet.constants'

export const withdrawSchema = z
  .object({
    amountSantim: z.number().int().min(WITHDRAWAL_LIMITS.minSantim, 'Withdraw at least ETB 50.').max(WITHDRAWAL_LIMITS.maxSantim, 'Withdraw at most ETB 10,000.'),
    /** A `code` from GET /wallet/banks. */
    bankCode: z.number().int().positive(),
    /** Digits only; a telebirr or M-Pesa number as 09… or 07…. */
    accountNumber: z.string().regex(/^\d{8,20}$/, 'Digits only.'),
    /** The account holder; leave out to use the user's own name. */
    accountName: z.string().trim().min(2).max(100).optional(),
    /** From POST /auth/confirm: the PIN, moments ago. */
    confirmToken: z.string().min(20).max(2_000),
    /** A new UUID per withdrawal, made by the app before sending: sending it again returns the same withdrawal. */
    requestKey: z.string().uuid().optional(),
  })
  .strict()

export const listWithdrawalsQuery = z
  .object({
    status: z.enum(['pending', 'sending', 'sent', 'paid', 'failed', 'review']).optional(),
    userId: z.string().uuid().optional(),
    /** `nextCursor` from the previous page. */
    cursor: z.string().uuid().optional(),
  })
  .strict()

/** After checking the payout in Chapa's dashboard: paid, or failed (the money goes back to the wallet). */
export const resolveWithdrawalSchema = z.object({ outcome: z.enum(['paid', 'failed']), reason: z.string().trim().min(3, 'Say what you saw, in a few words.').max(500) }).strict()

export type ListWithdrawalsQuery = z.infer<typeof listWithdrawalsQuery>
export type ResolveWithdrawalDto = z.infer<typeof resolveWithdrawalSchema>
export type WithdrawDto = z.infer<typeof withdrawSchema>
