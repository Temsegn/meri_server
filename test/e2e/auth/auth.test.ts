import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { EventBus } from '../../../src/core/queue/event-bus.service'
import { SignedIn } from '../../../src/modules/auth/events/signed-in.event'
import { SessionService } from '../../../src/modules/auth/services/session.service'
import { provider, startApi, type TestApi } from '../../support/app'
import { waitFor } from '../../support/wait'

let api: TestApi
let prisma: PrismaService
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
})
after(() => api.app.close())

const newPhone = () => `+2519${String(randomInt(0, 100_000_000)).padStart(8, '0')}`
const code = (res: { data: { error?: { code: string } } }) => res.data.error?.code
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

async function register(phone = newPhone(), pin = '2580') {
  const { proof } = await proveNumber(phone)
  const res = await api.call('POST', '/auth/register', { proof, name: 'Abebe Kebede', pin, device: 'Test phone' })
  assert.equal(res.status, 201, JSON.stringify(res.data))
  return { phone, pin, ...(res.data as { user: { id: string }; accessToken: string; refreshToken: string }) }
}

test('phone/code: limits per number, and the same answer for every number', async () => {
  const phone = newPhone()
  assert.equal(code(await api.call('POST', '/auth/phone/code', { phone: '0111223344' })), 'VALIDATION')
  const sent = await api.call('POST', '/auth/phone/code', { phone: `0${phone.slice(4)}` })
  assert.equal(sent.status, 200)
  assert.deepEqual(Object.keys(sent.data).sort(), ['devCode', 'expiresInSeconds', 'resendAfterSeconds'])
  assert.match(sent.data.devCode, /^\d{6}$/)
  assert.equal(code(await api.call('POST', '/auth/phone/code', { phone })), 'TOO_SOON')

  // Five codes an hour: older codes are moved back one minute at a time.
  for (let i = 0; i < 4; i++) {
    await prisma.phoneCode.updateMany({ where: { phone }, data: { createdAt: new Date(Date.now() - 2 * 60_000) } })
    assert.equal((await api.call('POST', '/auth/phone/code', { phone })).status, 200)
  }
  await prisma.phoneCode.updateMany({ where: { phone }, data: { createdAt: new Date(Date.now() - 2 * 60_000) } })
  assert.equal(code(await api.call('POST', '/auth/phone/code', { phone })), 'TOO_MANY_CODES')
})

test('phone/verify: wrong codes count, five at most, even in parallel', async () => {
  const phone = newPhone()
  const sent = await api.call('POST', '/auth/phone/code', { phone })
  const wrong = sent.data.devCode === '000000' ? '111111' : '000000'
  const first = await api.call('POST', '/auth/phone/verify', { phone, code: wrong })
  assert.deepEqual([first.status, code(first), first.data.error.fields], [400, 'WRONG_CODE', { code: 'Wrong code.' }])
  const tries = await Promise.all(Array.from({ length: 10 }, () => api.call('POST', '/auth/phone/verify', { phone, code: wrong })))
  assert.equal(tries.filter((res) => code(res) === 'WRONG_CODE').length, 4)
  assert.equal(code(await api.call('POST', '/auth/phone/verify', { phone, code: sent.data.devCode })), 'TOO_MANY_ATTEMPTS', 'even the right code')
})

test('register: a proof makes one account, once', async () => {
  const phone = newPhone()
  const { proof, registered } = await proveNumber(phone)
  assert.equal(registered, false)
  const weak = await api.call('POST', '/auth/register', { proof, name: 'Abebe', pin: '1234' })
  assert.deepEqual(weak.data.error.fields, { pin: 'This PIN is easy to guess. Choose another one.' })

  const results = await Promise.all(Array.from({ length: 5 }, () => api.call('POST', '/auth/register', { proof, name: '  Abebe Kebede ', pin: '2580' })))
  const made = results.filter((res) => res.status === 201)
  assert.equal(made.length, 1)
  assert.ok(results.filter((res) => res.status !== 201).every((res) => code(res) === 'VERIFY_AGAIN'))
  assert.deepEqual(Object.keys(made[0].data).sort(), ['accessToken', 'accessTokenExpiresIn', 'refreshToken', 'user'])
  assert.deepEqual({ ...made[0].data.user, id: undefined }, { id: undefined, name: 'Abebe Kebede', phone, role: 'USER' })
  assert.equal(await prisma.user.count({ where: { phone } }), 1)

  const again = await proveNumber(phone)
  assert.deepEqual([again.registered, again.firstName, again.pinLocked], [true, 'Abebe', false])
  assert.equal(code(await api.call('POST', '/auth/register', { proof: again.proof, name: 'Someone', pin: '1357' })), 'PHONE_TAKEN')
  assert.equal(code(await api.call('POST', '/auth/register', { proof: 'x'.repeat(40), name: 'Someone', pin: '1357' })), 'VERIFY_AGAIN')
})

test('sign-in: right PIN signs in and announces it; the proof works once', async () => {
  const { phone, user } = await register()
  const heard: string[] = []
  provider(api, 'core/queue/event-bus.service', EventBus).subscribe(SignedIn, `test.${phone}`, async (event) => {
    if (event.userId === user.id) heard.push(event.device)
  })
  const { proof } = await proveNumber(phone)
  const res = await api.call('POST', '/auth/sign-in', { proof, pin: '2580', device: 'Tecno Spark' })
  assert.equal(res.status, 200, JSON.stringify(res.data))
  assert.equal(res.data.user.id, user.id)
  assert.equal(code(await api.call('POST', '/auth/sign-in', { proof, pin: '2580' })), 'VERIFY_AGAIN')
  await waitFor(async () => heard.length === 1)
  assert.deepEqual(heard, ['Tecno Spark'])

  const sessions = provider(api, 'modules/auth/services/session.service', SessionService)
  const [live] = await prisma.session.findMany({ where: { userId: user.id, device: 'Tecno Spark' } })
  assert.deepEqual(await sessions.check(live.id, user.id), { role: 'USER' })
  assert.equal(await sessions.check(live.id, 'f4c1f7c4-0000-4000-8000-000000000000'), null)
})

test('sign-in: five wrong PINs lock it, even guessed in parallel; a typo keeps the proof', async () => {
  const { phone } = await register()
  const { proof } = await proveNumber(phone)
  const one = await api.call('POST', '/auth/sign-in', { proof, pin: '9999' })
  assert.deepEqual([one.status, one.data.error.message], [401, 'Wrong PIN. 4 tries left.'])
  const results = await Promise.all(Array.from({ length: 10 }, () => api.call('POST', '/auth/sign-in', { proof, pin: '9999' })))
  assert.equal(results.filter((res) => code(res) === 'WRONG_PIN').length, 3)
  assert.equal(results.filter((res) => code(res) === 'PIN_LOCKED').length, 7)
  assert.equal(code(await api.call('POST', '/auth/sign-in', { proof, pin: '2580' })), 'PIN_LOCKED', 'even the right PIN')
  assert.equal((await proveNumber(phone)).pinLocked, true)
})

test('sign-in: unknown numbers and admins are refused', async () => {
  const stranger = await proveNumber(newPhone())
  assert.equal(code(await api.call('POST', '/auth/sign-in', { proof: stranger.proof, pin: '2580' })), 'NOT_REGISTERED')
  const { phone } = await register()
  await prisma.user.update({ where: { phone }, data: { role: 'SUPER_ADMIN' } })
  const admin = await proveNumber(phone)
  assert.equal(code(await api.call('POST', '/auth/sign-in', { proof: admin.proof, pin: '2580' })), 'USE_ADMIN_SIGN_IN')
})

test('refresh: rotates; a lost answer may retry for 2 minutes; a stolen old token ends the session', async () => {
  const { refreshToken, user } = await register()
  const first = await api.call('POST', '/auth/refresh', { refreshToken })
  assert.equal(first.status, 200)
  assert.deepEqual(Object.keys(first.data).sort(), ['accessToken', 'accessTokenExpiresIn', 'refreshToken'])
  const retry = await api.call('POST', '/auth/refresh', { refreshToken })
  assert.equal(retry.status, 200, 'the old token still works right after rotation')

  await prisma.session.updateMany({ where: { userId: user.id }, data: { rotatedAt: new Date(Date.now() - 3 * 60_000) } })
  assert.equal(code(await api.call('POST', '/auth/refresh', { refreshToken })), 'SESSION_ENDED')
  assert.equal(code(await api.call('POST', '/auth/refresh', { refreshToken: retry.data.refreshToken })), 'SESSION_ENDED', 'the whole session ended')
  assert.equal(code(await api.call('POST', '/auth/refresh', { refreshToken: 'x'.repeat(43) })), 'SESSION_ENDED')
})
