import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import type { PrismaService } from '../../src/core/database/prisma.service'
import { SessionService } from '../../src/modules/auth/services/session.service'
import { provider, type TestApi } from './app'

/** An optional profile phone number. */
export const newPhone = () => `+2519${String(randomInt(0, 100_000_000)).padStart(8, '0')}`
export const newEmail = (who = 'user') => `${who}-${randomUUID()}@test.meri`
/** The PIN test users get: 6 digits. */
export const PIN = '258036'

export const errorCode = (res: { data: { error?: { code: string } } | null }) => res.data?.error?.code

/** Helpers that sign people up through the real endpoints, reading the emailed code from `devCode`. */
export function authHelpers(api: TestApi, prisma: PrismaService) {
  /** Lets a test ask the same address for another code at once (moves its earlier codes two hours back). */
  const forgetCodes = (email: string) => prisma.emailCode.updateMany({ where: { email }, data: { createdAt: new Date(Date.now() - 2 * 3_600_000) } })

  async function proveEmail(email: string) {
    await forgetCodes(email)
    const sent = await api.call('POST', '/auth/email/code', { email })
    assert.equal(sent.status, 200, JSON.stringify(sent.data))
    const verified = await api.call('POST', '/auth/email/verify', { email, code: sent.data.devCode })
    assert.equal(verified.status, 200, JSON.stringify(verified.data))
    return verified.data as { proof: string; registered: boolean; firstName?: string; pinLocked?: boolean; deleted?: boolean }
  }

  async function register(email = newEmail(), pin = PIN, device = 'Test phone') {
    const { proof } = await proveEmail(email)
    const res = await api.call('POST', '/auth/register', { proof, name: 'Abebe Kebede', pin, device })
    assert.equal(res.status, 201, JSON.stringify(res.data))
    return { email, pin, ...(res.data as { user: { id: string }; accessToken: string; refreshToken: string }) }
  }

  async function signIn(email: string, pin: string, device: string) {
    const res = await api.call('POST', '/auth/sign-in', { email, pin, device })
    assert.equal(res.status, 200, JSON.stringify(res.data))
    return res.data as { accessToken: string; refreshToken: string }
  }

  /**
   * A second device that is already signed in, for tests of syncing between phones. Signing in ends every other
   * session (one phone at a time), so this opens the session directly instead of through `/auth/sign-in`.
   */
  async function otherDevice(userId: string, device: string) {
    const { tokens } = await provider(api, 'modules/auth/services/session.service', SessionService).start(prisma, userId, device)
    return tokens as { accessToken: string; refreshToken: string }
  }

  return { forgetCodes, proveEmail, register, signIn, otherDevice }
}
