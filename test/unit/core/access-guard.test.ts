import 'reflect-metadata'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Reflector } from '@nestjs/core'
import { JwtService } from '@nestjs/jwt'
import type { ExecutionContext } from '@nestjs/common'
import { PUBLIC, type Role, SessionValidator, SUPER_ADMIN_ONLY } from '../../../src/core/access/access'
import { AccessGuard } from '../../../src/core/access/access.guard'
import { TokenService } from '../../../src/core/security/token.service'

const tokens = new TokenService(new JwtService())
const live = new Map<string, Role>([['s1', 'USER'], ['s2', 'SUPER_ADMIN']])
class Sessions extends SessionValidator {
  async check(sessionId: string) {
    const role = live.get(sessionId)
    return role ? { role } : null
  }
}
const guard = new AccessGuard(new Reflector(), tokens, new Sessions())

function call(handler: object, authorization?: string) {
  const req: { headers: Record<string, string>; user?: unknown } = { headers: authorization ? { authorization } : {} }
  const context = { getHandler: () => handler, getClass: () => class {}, switchToHttp: () => ({ getRequest: () => req }) }
  return { req, run: () => guard.canActivate(context as unknown as ExecutionContext) }
}
const open = () => undefined
const plain = () => undefined
const adminOnly = () => undefined
Reflect.defineMetadata(PUBLIC, true, open)
Reflect.defineMetadata(SUPER_ADMIN_ONLY, true, adminOnly)
const bearer = async (sid: string, purpose = 'access') => `Bearer ${await tokens.sign(purpose, { sub: 'u1', sid }, 60)}`
const refused = (code: string) => (error: { code: string }) => error.code === code

test('public routes need nothing', async () => {
  assert.equal(await call(open).run(), true)
})

test('other routes need a valid token for a live session', async () => {
  await assert.rejects(call(plain).run(), refused('UNAUTHENTICATED'))
  await assert.rejects(call(plain, 'Bearer nonsense').run(), refused('UNAUTHENTICATED'))
  await assert.rejects(call(plain, await bearer('s1', 'phone-proof')).run(), refused('UNAUTHENTICATED'))
  await assert.rejects(call(plain, await bearer('signed-out')).run(), refused('UNAUTHENTICATED'))
  const ok = call(plain, await bearer('s1'))
  assert.equal(await ok.run(), true)
  assert.deepEqual(ok.req.user, { userId: 'u1', sessionId: 's1', role: 'USER' })
})

test('super admin routes refuse users, using the role from the session, not the token', async () => {
  await assert.rejects(call(adminOnly, await bearer('s1')).run(), refused('FORBIDDEN'))
  assert.equal(await call(adminOnly, await bearer('s2')).run(), true)
})
