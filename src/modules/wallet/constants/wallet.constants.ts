/** Entries and withdrawals shown, newest first. */
export const HISTORY_SIZE = 50

export const WITHDRAWAL_LIMITS = {
  minSantim: 5_000,
  maxSantim: 1_000_000,
  perDay: 3,
  /** With no answer from Chapa by then, a super admin decides; money is never refunded on a guess. */
  reviewAfterHours: 72,
} as const

export const SEND_PAYOUT_JOB = 'wallet.send-payout'
/** Payloads of the job above. */
export type SendPayoutJob = { id: string }
