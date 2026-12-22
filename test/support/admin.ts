import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import type { PrismaService } from '../../src/core/database/prisma.service'
import { HashingService } from '../../src/core/security/hashing.service'
import { provider, type TestApi } from './app'
import { type authHelpers, newPhone } from './auth'

export const ADMIN_PASSWORD = 'correct horse battery'
export const newEmail = () => `admin-${randomUUID()}@test.meri`
/** A random caller address, sent as x-forwarded-for. */
export const anyIp = () => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`

/** Super admins for tests: created straight in the database, signed in through the real two steps. */
export function adminHelpers(api: TestApi, prisma: PrismaService, helpers: ReturnType<typeof authHelpers>) {
  /** Admin routes allow 20 calls a minute per IP; each call comes from its own address, except in the limit test. */
  const call = (method: string, path: string, body?: unknown, token?: string) => api.call(method, path, body, token, anyIp())

  async function createAdmin(password = ADMIN_PASSWORD) {
    const passwordHash = await provider(api, 'core/security/hashing.service', HashingService).hash(password)
    const email = newEmail()
    const admin = await prisma.user.create({ data: { name: 'Selam Admin', email, phone: newPhone(), role: 'SUPER_ADMIN', credential: { create: { passwordHash } } } })
    return { ...admin, email }
  }

  async function adminSignIn(email: string, password = ADMIN_PASSWORD) {
    await helpers.forgetCodes((await prisma.user.findUniqueOrThrow({ where: { email } })).phone)
    const first = await call('POST', '/auth/admin/sign-in', { email, password })
    assert.equal(first.status, 200, JSON.stringify(first.data))
    const second = await call('POST', '/auth/admin/sign-in/verify', { challenge: first.data.challenge, code: first.data.devCode, device: 'Admin laptop' })
    assert.equal(second.status, 200, JSON.stringify(second.data))
    return second.data as { user: { id: string; email: string; role: string }; accessToken: string; refreshToken: string }
  }

  return { call, createAdmin, adminSignIn }
}
