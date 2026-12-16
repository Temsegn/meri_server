import { Injectable } from '@nestjs/common'
import { ThrottlerGuard } from '@nestjs/throttler'
import type { AuthedRequest } from '../decorators/auth.decorators'

/**
 * Rate limits per signed-in user instead of per IP. Mobile carriers put many people behind one IP
 * (CGNAT), so IP limits punish everyone on the same network. Anonymous requests still use the IP.
 * Registered after AuthGuard so `req.auth` is set.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, any>): Promise<string> {
    const userId = (req as AuthedRequest).auth?.userId
    return userId ? `user:${userId}` : `ip:${req.ip ?? 'unknown'}`
  }
}
