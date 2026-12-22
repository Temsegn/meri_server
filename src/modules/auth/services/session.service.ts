import { HttpStatus, Injectable, Logger } from '@nestjs/common'
import { SessionValidator } from '../../../core/access/access'
import type { Db } from '../../../core/database/db'
import { AppError } from '../../../core/http/app-error'
import { randomToken, sha256 } from '../../../core/security/secrets'
import { TokenService } from '../../../core/security/token.service'
import { ACCESS_TOKEN_TTL_SECONDS, REFRESH_GRACE_MS, TOKEN_PURPOSE } from '../constants/auth.constants'
import { SessionRepository } from '../repositories/session.repository'

/**
 * Signed-in devices. A short-lived access token (15 minutes) plus a refresh token that rotates on every use.
 * An app user's session never ends on its own: only signing out, a PIN reset or theft detection ends it.
 * Super admin sessions also end after ADMIN_SESSION_HOURS.
 */
@Injectable()
export class SessionService extends SessionValidator {
  private readonly logger = new Logger(SessionService.name)

  constructor(
    private readonly sessions: SessionRepository,
    private readonly tokens: TokenService,
  ) {
    super()
  }

  /** `expiresAt` for super admins; app users' sessions never end on their own. */
  async start(db: Db, userId: string, device: string, expiresAt?: Date) {
    const refreshToken = randomToken()
    const { id } = await this.sessions.create(db, { userId, device, refreshHash: sha256(refreshToken), expiresAt })
    return { sessionId: id, tokens: await this.issue(userId, id, refreshToken) }
  }

  async refresh(refreshToken: string) {
    const hash = sha256(refreshToken)
    const next = randomToken()
    let session = await this.sessions.rotate(hash, sha256(next))
    if (!session) {
      const previous = await this.sessions.findByPreviousHash(hash)
      const ended = !previous || previous.revokedAt || (previous.expiresAt && previous.expiresAt < new Date())
      if (previous && !ended && previous.rotatedAt && Date.now() - previous.rotatedAt.getTime() < REFRESH_GRACE_MS) {
        session = await this.sessions.replaceCurrent(previous.id, sha256(next))
      } else if (previous && !ended) {
        // An old token came back after it was replaced: someone else may hold a copy. End the session for everyone.
        this.logger.warn(`Old refresh token reused; session ${previous.id} revoked.`)
        await this.sessions.revoke(previous.id)
      }
    }
    if (!session) throw new AppError(HttpStatus.UNAUTHORIZED, 'SESSION_ENDED', 'Your session has ended. Please sign in again.')
    return this.issue(session.userId, session.id, next)
  }

  /** The user's signed-in devices, most recently used first. */
  async list(userId: string, currentSessionId: string) {
    const sessions = await this.sessions.listLive(userId)
    return { items: sessions.map((session) => ({ ...session, current: session.id === currentSessionId })) }
  }

  async signOut(sessionId: string) {
    await this.sessions.revoke(sessionId)
  }

  async signOutDevice(userId: string, sessionId: string) {
    if (!(await this.sessions.revokeOwned(sessionId, userId))) {
      throw new AppError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'This device is already signed out.')
    }
  }

  /** After a PIN change or reset: every other device must sign in again. */
  signOutOthers(db: Db, userId: string, keepSessionId?: string) {
    return this.sessions.revokeAll(db, userId, keepSessionId)
  }

  /** For the access guard, on every request. */
  check(sessionId: string, userId: string) {
    return this.sessions.roleIfLive(sessionId, userId)
  }

  private async issue(userId: string, sessionId: string, refreshToken: string) {
    const accessToken = await this.tokens.sign(TOKEN_PURPOSE.access, { sub: userId, sid: sessionId }, ACCESS_TOKEN_TTL_SECONDS)
    return { accessToken, accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS, refreshToken }
  }
}
