import { HttpStatus } from '@nestjs/common'
import { AppError } from '../../../core/http/app-error'

/** Every error the payments module sends. */
export const PaymentsErrors = {
  notFound: () => new AppError(HttpStatus.NOT_FOUND, 'PAYMENT_NOT_FOUND', 'There is no such payment.'),
  unavailable: () => new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'PAYMENTS_UNAVAILABLE', 'Payments are not available right now. Try again later.'),
  providerFailed: () => new AppError(HttpStatus.BAD_GATEWAY, 'PAYMENT_PROVIDER_FAILED', 'Chapa couldn’t start the payment. Try again in a moment.'),
  chargeRefused: () =>
    new AppError(HttpStatus.UNPROCESSABLE_ENTITY, 'PAYMENT_REFUSED', 'Chapa couldn’t send a payment prompt to this number. Check the number and the wallet, then try again.'),
  inProgress: () => new AppError(HttpStatus.CONFLICT, 'PAYMENT_IN_PROGRESS', 'Approve the payment on your phone first, or wait a few minutes.'),
  tooManyCheckouts: () => new AppError(HttpStatus.TOO_MANY_REQUESTS, 'TOO_MANY_CHECKOUTS', 'Too many payment attempts. Try again in an hour.'),
  badSignature: () => new AppError(HttpStatus.UNAUTHORIZED, 'INVALID_SIGNATURE', 'This request isn’t signed by Chapa.'),
}
