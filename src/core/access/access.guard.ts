import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Request } from 'express'
import { AppError } from '../http/app-error'
import { TokenService } from '../security/token.service'
import { AccessCache } from './access-cache'
import { PUBLIC, type Role, SessionValidator, SUPER_ADMIN_ONLY } from './access'

type AccessClaims = { sub: string; sid: string }

/** Every route needs a valid access token for a live session, unless it's @Public. */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly sessions: SessionValidator,
    private readonly cache: AccessCache,
  ) {}

  async canActivate(context: ExecutionContext) {
    const targets = [context.getHandler(), context.getClass()]
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, targets)) return true

    const req = context.switchToHttp().getRequest<Request>()
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1]
    const claims = token ? await this.tokens.verify<AccessClaims>('access', token) : null
    const adminOnly = this.reflector.getAllAndOverride<boolean>(SUPER_ADMIN_ONLY, targets) === true
    const role = claims ? await this.roleOf(claims, adminOnly) : null
    if (!claims || !role) throw new AppError(HttpStatus.UNAUTHORIZED, 'UNAUTHENTICATED', 'Please sign in.')

    if (adminOnly && role !== 'SUPER_ADMIN') {
      throw new AppError(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'You don’t have access to this.')
    }
    req.user = { userId: claims.sub, sessionId: claims.sid, role }
    return true
  }

  /** The session's role if it is live. Admin routes always ask the database; others may use a recent answer. */
  private async roleOf({ sid, sub }: AccessClaims, fresh: boolean): Promise<Role | null> {
    const remembered = fresh ? undefined : this.cache.get(sid, sub)
    if (remembered) return remembered
    const session = await this.sessions.check(sid, sub)
    if (session) this.cache.set(sid, sub, session.role)
    return session?.role ?? null
  }
}
