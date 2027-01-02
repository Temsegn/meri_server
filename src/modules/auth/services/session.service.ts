import { Injectable, Logger } from '@nestjs/common'
import { SessionValidator } from '../../../core/access/access'
import { AccessCache } from '../../../core/access/access-cache'
import type { Db } from '../../../core/database/db'
import { randomToken, sha256 } from '../../../core/security/secrets'
import { TokenService } from '../../../core/security/token.service'
import { UsersService } from '../../users/services/users.service'
import { ACCESS_TOKEN_TTL_SECONDS, REFRESH_GRACE_MS, TOKEN_PURPOSE } from '../constants/auth.constants'
import { AuthErrors } from '../constants/auth.errors'
import { SessionRepository } from '../repositories/session.repository'

/**
 * Signed-in devices: a 15-minute access token plus a refresh token that changes on every use.
 * App users stay signed in until they sign out; super admin sessions also end after ADMIN_SESSION_HOURS, or
 * ADMIN_IDLE_MINUTES without a request.
 */
@Injectable()
export class SessionService extends SessionValidator {
  private readonly logger = new Logger(SessionService.name)

  constructor(
    private readonly sessions: SessionRepository,
    private readonly tokens: TokenService,
    private readonly users: UsersService,
    private readonly cache: AccessCache,
  ) {
    super()
  }

  async start(db: Db, userId: string, device: string, expiresAt?: Date) {
    const refreshToken = randomToken()
    const { id } = await this.sessions.create(db, { userId, device, refreshHash: sha256(refreshToken), expiresAt })
    return { sessionId: id, tokens: await this.issue(userId, id, refreshToken) }
  }

  async refresh(refreshToken: string) {
    const hash = sha256(refreshToken)
    const next = randomToken()
    const session = (await this.sessions.rotate(hash, sha256(next))) ?? (await this.retryWithPrevious(hash, sha256(next)))
    if (!session) throw AuthErrors.sessionEnded()
    // A deleted or suspended account gets no new tokens, even before its sessions are ended.
    if (!(await this.users.find({ id: session.userId }))) {
      await this.end(session.id)
      throw AuthErrors.sessionEnded()
    }
    return this.issue(session.userId, session.id, next)
  }

  /** The user's signed-in devices, most recently used first. */
  async list(userId: string, currentSessionId: string) {
    const sessions = await this.sessions.listLive(userId)
    return { items: sessions.map((session) => ({ ...session, current: session.id === currentSessionId })) }
  }

  signOut(sessionId: string) {
    return this.end(sessionId)
  }

  async signOutDevice(userId: string, sessionId: string) {
    const ended = await this.sessions.revokeOwned(sessionId, userId)
    this.cache.forgetSession(sessionId)
    if (!ended) throw AuthErrors.deviceSignedOut()
  }

  /**
   * After a PIN or password change or reset, deletion or suspension: every other device must sign in again. The cache
   * is cleared now and again after a short wait, because `db` may be a transaction that commits a moment later.
   */
  async signOutOthers(db: Db, userId: string, keepSessionId?: string) {
    await this.sessions.revokeAll(db, userId, keepSessionId)
    this.cache.forgetUser(userId)
    setTimeout(() => this.cache.forgetUser(userId), 1_000).unref()
  }

  /** For the access guard, on every request: the session must be live; the role comes from the users module. */
  async check(sessionId: string, userId: string) {
    if (!(await this.sessions.isLive(sessionId, userId))) return null
    const user = await this.users.find({ id: userId })
    if (!user) return null
    if (user.role === 'SUPER_ADMIN') await this.sessions.touch(sessionId)
    return { role: user.role }
  }

  /**
   * The token before the last rotation. Right after a rotation it is a phone that lost the answer: let it retry.
   * Later it means someone else may hold a copy: end the session for everyone.
   */
  private async retryWithPrevious(hash: string, nextHash: string) {
    const session = await this.sessions.findLiveByPreviousHash(hash)
    if (!session) return null
    if (session.rotatedAt && Date.now() - session.rotatedAt.getTime() < REFRESH_GRACE_MS) return this.sessions.replaceCurrent(session.id, nextHash)
    this.logger.warn(`Old refresh token reused; session ${session.id} ended.`)
    await this.end(session.id)
    return null
  }

  private async end(sessionId: string) {
    await this.sessions.revoke(sessionId)
    this.cache.forgetSession(sessionId)
  }

  private async issue(userId: string, sessionId: string, refreshToken: string) {
    const accessToken = await this.tokens.sign(TOKEN_PURPOSE.access, { sub: userId, sid: sessionId }, ACCESS_TOKEN_TTL_SECONDS)
    return { accessToken, accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS, refreshToken }
  }
}
