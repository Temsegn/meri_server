import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Request } from 'express'
import { AppError } from '../http/app-error'
import { TokenService } from '../security/token.service'
import { PUBLIC, SessionValidator, SUPER_ADMIN_ONLY } from './access'

type AccessClaims = { sub: string; sid: string }

/** Every route needs a valid access token for a live session, unless it's @Public. */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly sessions: SessionValidator,
  ) {}

  async canActivate(context: ExecutionContext) {
    const targets = [context.getHandler(), context.getClass()]
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, targets)) return true

    const req = context.switchToHttp().getRequest<Request>()
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1]
    const claims = token ? await this.tokens.verify<AccessClaims>('access', token) : null
    const session = claims ? await this.sessions.check(claims.sid, claims.sub) : null
    if (!claims || !session) throw new AppError(HttpStatus.UNAUTHORIZED, 'UNAUTHENTICATED', 'Please sign in.')

    if (this.reflector.getAllAndOverride<boolean>(SUPER_ADMIN_ONLY, targets) && session.role !== 'SUPER_ADMIN') {
      throw new AppError(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'You don’t have access to this.')
    }
    req.user = { userId: claims.sub, sessionId: claims.sid, role: session.role }
    return true
  }
}
