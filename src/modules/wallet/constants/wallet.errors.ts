import { HttpStatus } from '@nestjs/common'
import { AppError } from '../../../core/http/app-error'

/** Every error the wallet module sends. */
export const WalletErrors = {
  unavailable: () => new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'WITHDRAWALS_UNAVAILABLE', 'Withdrawals aren’t available right now. Try again later.'),
  unknownBank: () => new AppError(HttpStatus.BAD_REQUEST, 'VALIDATION', 'Choose a bank from the list.', { bankCode: 'Not available for payouts.' }),
  badAccount: (digits: number) =>
    new AppError(HttpStatus.BAD_REQUEST, 'VALIDATION', `This account number should have ${digits} digits.`, { accountNumber: `Use ${digits} digits.` }),
  notEnough: () => new AppError(HttpStatus.CONFLICT, 'INSUFFICIENT_BALANCE', 'Your wallet doesn’t have that much.'),
  inProgress: () => new AppError(HttpStatus.CONFLICT, 'WITHDRAWAL_IN_PROGRESS', 'Wait for your last withdrawal to finish.'),
  notFound: () => new AppError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'There is no such withdrawal.'),
  settled: () => new AppError(HttpStatus.CONFLICT, 'WITHDRAWAL_SETTLED', 'This withdrawal is already paid or failed.'),
  underReview: () => new AppError(HttpStatus.CONFLICT, 'WALLET_UNDER_REVIEW', 'Your wallet is being checked by our team. Withdrawals are paused until then.'),
  noSuchUser: () => new AppError(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'There is no such app user.'),
  platformTooLow: () => new AppError(HttpStatus.CONFLICT, 'PLATFORM_BALANCE_LOW', 'The platform balance is lower than this amount.'),
  tooMany: () => new AppError(HttpStatus.TOO_MANY_REQUESTS, 'TOO_MANY_WITHDRAWALS', 'You can withdraw 3 times a day. Try again tomorrow.'),
}
