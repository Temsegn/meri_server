import { HttpStatus, Injectable } from '@nestjs/common'
import type { AccessUser } from '../access/access'
import { AppError } from '../http/app-error'
import { TokenService } from './token.service'

const PURPOSE = 'confirm'
const TTL_SECONDS = 5 * 60

/**
 * Proof that the signed-in person entered their PIN or password moments ago, asked for before actions like deleting
 * the account. The auth module issues it after checking the secret; any module checks it here, without importing auth.
 * It is bound to the session, so it can't be used from another device.
 */
@Injectable()
export class IdentityConfirmation {
  constructor(private readonly tokens: TokenService) {}

  /** Only after the PIN or password was checked. */
  async issue(user: AccessUser) {
    const confirmToken = await this.tokens.sign(PURPOSE, { sub: user.userId, sid: user.sessionId }, TTL_SECONDS)
    return { confirmToken, expiresInSeconds: TTL_SECONDS }
  }

  /** Throws 403 CONFIRM_AGAIN unless the token is this session's and still fresh. */
  async assert(user: AccessUser, confirmToken: string) {
    const claims = await this.tokens.verify<{ sub?: unknown; sid?: unknown }>(PURPOSE, confirmToken)
    if (claims?.sub !== user.userId || claims.sid !== user.sessionId) {
      throw new AppError(HttpStatus.FORBIDDEN, 'CONFIRM_AGAIN', 'Enter your PIN or password again to continue.', { confirmToken: 'Expired.' })
    }
  }
}
