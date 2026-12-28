import 'reflect-metadata'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Reflector } from '@nestjs/core'
import { JwtService } from '@nestjs/jwt'
import type { ExecutionContext } from '@nestjs/common'
import { PUBLIC, type Role, SessionValidator, SUPER_ADMIN_ONLY } from '../../../src/core/access/access'
import { AccessCache } from '../../../src/core/access/access-cache'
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
const guard = new AccessGuard(new Reflector(), tokens, new Sessions(), new AccessCache())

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

test('a live session is remembered briefly; admin routes always ask again', async () => {
  let asked = 0
  const roles = new Map<string, Role>([['s3', 'SUPER_ADMIN']])
  class Counting extends SessionValidator {
    async check(sessionId: string) {
      asked++
      const role = roles.get(sessionId)
      return role ? { role } : null
    }
  }
  const cache = new AccessCache()
  const counted = new AccessGuard(new Reflector(), tokens, new Counting(), cache)
  const run = async (handler: object) => {
    const req = { headers: { authorization: await bearer('s3') } }
    const context = { getHandler: () => handler, getClass: () => class {}, switchToHttp: () => ({ getRequest: () => req }) }
    return counted.canActivate(context as unknown as ExecutionContext)
  }
  await run(plain)
  await run(plain)
  assert.equal(asked, 1, 'the second request used the remembered answer')
  await run(adminOnly)
  assert.equal(asked, 2, 'admin routes check the database every time')
  roles.delete('s3')
  cache.forgetUser('u1')
  await assert.rejects(run(plain), refused('UNAUTHENTICATED'))
})
