import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
import type { PrismaService } from '../../src/core/database/prisma.service'
import type { TestApi } from './app'

export const newPhone = () => `+2519${String(randomInt(0, 100_000_000)).padStart(8, '0')}`

export const errorCode = (res: { data: { error?: { code: string } } | null }) => res.data?.error?.code

/** Helpers that sign people up through the real endpoints, reading the SMS code from `devCode`. */
export function authHelpers(api: TestApi, prisma: PrismaService) {
  /** Lets a test ask the same number for another code at once (moves its earlier codes two hours back). */
  const forgetCodes = (phone: string) => prisma.phoneCode.updateMany({ where: { phone }, data: { createdAt: new Date(Date.now() - 2 * 3_600_000) } })

  async function proveNumber(phone: string) {
    await forgetCodes(phone)
    const sent = await api.call('POST', '/auth/phone/code', { phone })
    assert.equal(sent.status, 200, JSON.stringify(sent.data))
    const verified = await api.call('POST', '/auth/phone/verify', { phone, code: sent.data.devCode })
    assert.equal(verified.status, 200, JSON.stringify(verified.data))
    return verified.data as { proof: string; registered: boolean; firstName?: string; pinLocked?: boolean }
  }

  async function register(phone = newPhone(), pin = '2580', device = 'Test phone') {
    const { proof } = await proveNumber(phone)
    const res = await api.call('POST', '/auth/register', { proof, name: 'Abebe Kebede', pin, device })
    assert.equal(res.status, 201, JSON.stringify(res.data))
    return { phone, pin, ...(res.data as { user: { id: string }; accessToken: string; refreshToken: string }) }
  }

  async function signIn(phone: string, pin: string, device: string) {
    const { proof } = await proveNumber(phone)
    const res = await api.call('POST', '/auth/sign-in', { proof, pin, device })
    assert.equal(res.status, 200, JSON.stringify(res.data))
    return res.data as { accessToken: string; refreshToken: string }
  }

  return { forgetCodes, proveNumber, register, signIn }
}
