import { z } from 'zod'

export const listPlatformQuery = z
  .object({
    kind: z.enum(['premium_payment', 'payment_fee', 'invite_reward', 'youtube_reward', 'admin_transfer', 'payout_fee']).optional(),
    userId: z.string().uuid().optional(),
    /** `nextCursor` from the previous page. */
    cursor: z.string().uuid().optional(),
  })
  .strict()

/** From the platform balance into a user's wallet. `confirmToken` from POST /auth/confirm with the admin's password. */
export const transferSchema = z
  .object({
    amountSantim: z.number().int().min(100, 'Send at least ETB 1.').max(10_000_000),
    reason: z.string().trim().min(3, 'Say why, in a few words.').max(300),
    confirmToken: z.string().min(20).max(2_000),
  })
  .strict()

export type ListPlatformQuery = z.infer<typeof listPlatformQuery>
export type TransferDto = z.infer<typeof transferSchema>
