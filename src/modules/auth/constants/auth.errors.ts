import { HttpStatus } from '@nestjs/common'
import { AppError } from '../../../core/http/app-error'

/** Every error the auth module sends, in one place. Apps branch on the code; the message is shown to the user. */
export const AuthErrors = {
  // Emailed codes and proofs
  tooSoon: (seconds: number) => new AppError(HttpStatus.TOO_MANY_REQUESTS, 'TOO_SOON', `Wait ${seconds} seconds before asking for another code.`),
  tooManyCodes: () => new AppError(HttpStatus.TOO_MANY_REQUESTS, 'TOO_MANY_CODES', 'Too many codes for this email. Try again in an hour.'),
  codeExpired: () => new AppError(HttpStatus.BAD_REQUEST, 'CODE_EXPIRED', 'This code has expired. Ask for a new one.', { code: 'Expired.' }),
  tooManyAttempts: () => new AppError(HttpStatus.TOO_MANY_REQUESTS, 'TOO_MANY_ATTEMPTS', 'Too many wrong codes. Ask for a new one.', { code: 'Ask for a new code.' }),
  wrongCode: () => new AppError(HttpStatus.BAD_REQUEST, 'WRONG_CODE', 'That code is not right. Check the email we sent.', { code: 'Wrong code.' }),
  verifyAgain: () => new AppError(HttpStatus.UNAUTHORIZED, 'VERIFY_AGAIN', 'Please confirm your email again.'),

  // App users
  notRegistered: () => new AppError(HttpStatus.NOT_FOUND, 'NOT_REGISTERED', 'No account uses this email yet.'),
  accountDeleted: () => new AppError(HttpStatus.FORBIDDEN, 'ACCOUNT_DELETED', 'This account was deleted. Restore it to continue.'),
  accountSuspended: (reason: string | null) =>
    new AppError(HttpStatus.FORBIDDEN, 'ACCOUNT_SUSPENDED', reason ? `Your account is suspended: ${reason}` : 'Your account is suspended.'),
  nothingToRestore: () => new AppError(HttpStatus.NOT_FOUND, 'NOTHING_TO_RESTORE', 'There is no deleted account with this email.'),
  useAdminSignIn: () => new AppError(HttpStatus.FORBIDDEN, 'USE_ADMIN_SIGN_IN', 'Admins sign in on the admin site.'),
  noPin: () => new AppError(HttpStatus.FORBIDDEN, 'NO_PIN', 'This account has no PIN.'),
  /** Sign-in: the same answer for an unknown email and a wrong PIN, so it never tells who has an account. */
  wrongEmailOrPin: () => new AppError(HttpStatus.UNAUTHORIZED, 'WRONG_EMAIL_OR_PIN', 'Email or PIN is not right.', { pin: 'Check your email and PIN.' }),
  /** 401 at sign-in; 400 when already signed in, so the app doesn't read it as "session over". */
  wrongPin: (triesLeft: number, field: 'pin' | 'currentPin', signedIn: boolean) =>
    new AppError(signedIn ? HttpStatus.BAD_REQUEST : HttpStatus.UNAUTHORIZED, 'WRONG_PIN', `Wrong PIN. ${triesLeft} ${triesLeft === 1 ? 'try' : 'tries'} left.`, {
      [field]: 'Wrong PIN.',
    }),
  /** A signed-in admin's password: 400, so the admin site doesn't read it as "session over". */
  wrongPassword: (field: 'password' | 'currentPassword') =>
    new AppError(HttpStatus.BAD_REQUEST, 'WRONG_PASSWORD', 'That password is not right.', { [field]: 'Wrong password.' }),
  secretRequired: (field: 'pin' | 'password') =>
    new AppError(HttpStatus.BAD_REQUEST, 'VALIDATION', 'Check the highlighted fields.', { [field]: field === 'pin' ? 'Enter your PIN.' : 'Enter your password.' }),
  sameEmail: () => new AppError(HttpStatus.BAD_REQUEST, 'SAME_EMAIL', 'This is already your email.', { proof: 'Same email.' }),
  pinLocked: () => new AppError(HttpStatus.FORBIDDEN, 'PIN_LOCKED', 'Your PIN is locked after too many wrong tries. Reset it with a code sent to your email.'),

  // Sessions
  sessionEnded: () => new AppError(HttpStatus.UNAUTHORIZED, 'SESSION_ENDED', 'Your session has ended. Please sign in again.'),
  deviceSignedOut: () => new AppError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'This device is already signed out.'),

  // Super admins
  invalidCredentials: () => new AppError(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS', 'Email or password is not right.'),
  accountLocked: () =>
    new AppError(HttpStatus.FORBIDDEN, 'ACCOUNT_LOCKED', 'This account is locked after too many wrong passwords. Use “Forgot password” to unlock it.'),
  /** One answer for a wrong, used or expired code and for emails that aren't an admin's. */
  resetCodeInvalid: () =>
    new AppError(HttpStatus.BAD_REQUEST, 'RESET_CODE_INVALID', 'That code is wrong or has expired. Ask for a new one.', { code: 'Wrong or expired code.' }),
  signInAgain: () => new AppError(HttpStatus.UNAUTHORIZED, 'SIGN_IN_AGAIN', 'Please sign in again.'),
  inviteGone: () => new AppError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'This invite was already used, canceled or has expired.'),
  emailOfAppUser: () => new AppError(HttpStatus.CONFLICT, 'EMAIL_TAKEN', 'This email belongs to an app user. Invite another email.', { email: 'Use another email.' }),
  inviteInvalid: () => new AppError(HttpStatus.BAD_REQUEST, 'INVITE_INVALID', 'This invite link has expired or was already used. Ask for a new one.'),
}
