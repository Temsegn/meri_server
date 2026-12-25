import type { WithdrawalStatus } from '@prisma/client'

type WithdrawalRow = { id: string; amountSantim: number; bankName: string; accountNumber: string; status: WithdrawalStatus; createdAt: Date; settledAt: Date | null }

/** Users see processing, paid or failed, and only the end of the account number. */
export const withdrawalView = ({ id, amountSantim, bankName, accountNumber, status, createdAt, settledAt }: WithdrawalRow) => ({
  id,
  amountSantim,
  bankName,
  account: `••${accountNumber.slice(-4)}`,
  status: status === 'paid' || status === 'failed' ? status : ('processing' as const),
  createdAt,
  settledAt,
})
