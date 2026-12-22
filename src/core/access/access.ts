import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common'
import type { Request } from 'express'

export type Role = 'USER' | 'SUPER_ADMIN'

/** The signed-in caller, set by AccessGuard. */
export type AccessUser = { userId: string; sessionId: string; role: Role }

declare module 'express-serve-static-core' {
  interface Request {
    user?: AccessUser
  }
}

export const PUBLIC = 'access:public'
export const SUPER_ADMIN_ONLY = 'access:super-admin'

/** Anyone may call it, signed in or not. Every other route needs a signed-in caller. */
export const Public = () => SetMetadata(PUBLIC, true)

/** Only super admins. */
export const SuperAdmin = () => SetMetadata(SUPER_ADMIN_ONLY, true)

/** The signed-in caller of a route that isn't @Public. */
export const CurrentUser = createParamDecorator((_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<Request>().user!)

/**
 * Implemented by the auth module, which owns sessions: is this session still signed in, and what is the user's role
 * now? Asked on every request, so signing out, suspension and role changes apply at once.
 */
export abstract class SessionValidator {
  abstract check(sessionId: string, userId: string): Promise<{ role: Role } | null>
}
