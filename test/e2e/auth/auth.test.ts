import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { MailService } from '../../../src/core/mail/mail.service'
import { EventBus } from '../../../src/core/queue/event-bus.service'
import { SignedIn } from '../../../src/modules/auth/events/signed-in.event'
import { SessionService } from '../../../src/modules/auth/services/session.service'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode, newEmail, PIN } from '../../support/auth'
import { waitFor } from '../../support/wait'

let api: TestApi
let prisma: PrismaService
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  ;({ proveEmail, register } = authHelpers(api, prisma))
})
after(() => api.app.close())

let proveEmail: ReturnType<typeof authHelpers>['proveEmail']
let register: ReturnType<typeof authHelpers>['register']
const code = errorCode
/** Moves an address's codes two minutes back, past the one-a-minute wait. */
const aMinuteLater = (email: string) => prisma.emailCode.updateMany({ where: { email }, data: { createdAt: new Date(Date.now() - 2 * 60_000) } })

test('email/code: limits per address, any spelling of it, and the same answer for every address', async () => {
  const email = newEmail()
  assert.equal(code(await api.call('POST', '/auth/email/code', { email: 'not-an-email' })), 'VALIDATION')
  const sent = await api.call('POST', '/auth/email/code', { email: `  ${email.toUpperCase()} ` })
  assert.equal(sent.status, 200)
  assert.deepEqual(Object.keys(sent.data).sort(), ['devCode', 'expiresInSeconds', 'resendAfterSeconds'])
  assert.match(sent.data.devCode, /^\d{6}$/)
  assert.equal(await prisma.emailCode.count({ where: { email } }), 1, 'stored lower-cased')
  assert.equal(code(await api.call('POST', '/auth/email/code', { email })), 'TOO_SOON')

  // Five codes an hour.
  for (let i = 0; i < 4; i++) {
    await aMinuteLater(email)
    assert.equal((await api.call('POST', '/auth/email/code', { email })).status, 200)
  }
  await aMinuteLater(email)
  assert.equal(code(await api.call('POST', '/auth/email/code', { email })), 'TOO_MANY_CODES')
})

test('email/code: the code is emailed to that address', async () => {
  const mail = provider(api, 'core/mail/mail.service', MailService)
  const outbox: { to: string; subject: string; text: string }[] = []
  const send = mail.send
  mail.send = async (message) => {
    outbox.push(message)
    return send.call(mail, message)
  }
  try {
    const email = newEmail()
    const sent = await api.call('POST', '/auth/email/code', { email })
    assert.equal(outbox.length, 1)
    assert.equal(outbox[0].to, email)
    assert.ok(outbox[0].text.includes(sent.data.devCode))
  } finally {
    mail.send = send
  }
})

test('email/verify: wrong codes count, five at most, even in parallel', async () => {
  const email = newEmail()
  const sent = await api.call('POST', '/auth/email/code', { email })
  const wrong = sent.data.devCode === '000000' ? '111111' : '000000'
  const first = await api.call('POST', '/auth/email/verify', { email, code: wrong })
  assert.deepEqual([first.status, code(first), first.data.error.fields], [400, 'WRONG_CODE', { code: 'Wrong code.' }])
  const tries = await Promise.all(Array.from({ length: 10 }, () => api.call('POST', '/auth/email/verify', { email, code: wrong })))
  assert.equal(tries.filter((res) => code(res) === 'WRONG_CODE').length, 4)
  assert.equal(code(await api.call('POST', '/auth/email/verify', { email, code: sent.data.devCode })), 'TOO_MANY_ATTEMPTS', 'even the right code')
})

test('email/verify: after a resend the first code still works (emails can arrive out of order)', async () => {
  const email = newEmail()
  const first = await api.call('POST', '/auth/email/code', { email })
  await aMinuteLater(email)
  const second = await api.call('POST', '/auth/email/code', { email })
  assert.equal(second.status, 200)
  const verified = await api.call('POST', '/auth/email/verify', { email, code: first.data.devCode })
  assert.equal(verified.status, 200, JSON.stringify(verified.data))
  assert.equal(typeof verified.data.proof, 'string')

  await prisma.emailCode.updateMany({ where: { email }, data: { expiresAt: new Date(Date.now() - 1_000) } })
  assert.equal(code(await api.call('POST', '/auth/email/verify', { email, code: second.data.devCode })), 'CODE_EXPIRED')
})

test('register: a proof makes one account, once; any 6-digit PIN', async () => {
  const email = newEmail()
  const { proof, registered } = await proveEmail(email)
  assert.equal(registered, false)
  const short = await api.call('POST', '/auth/register', { proof, name: 'Abebe', pin: '2580' })
  assert.deepEqual(short.data.error.fields, { pin: 'Enter 6 digits.' })

  const results = await Promise.all(Array.from({ length: 5 }, () => api.call('POST', '/auth/register', { proof, name: '  Abebe Kebede ', pin: '123456' })))
  const made = results.filter((res) => res.status === 201)
  assert.equal(made.length, 1, 'an easy PIN like 123456 is allowed')
  assert.ok(results.filter((res) => res.status !== 201).every((res) => code(res) === 'VERIFY_AGAIN'))
  assert.deepEqual(Object.keys(made[0].data).sort(), ['accessToken', 'accessTokenExpiresIn', 'refreshToken', 'user'])
  assert.deepEqual({ ...made[0].data.user, id: undefined, createdAt: undefined }, { id: undefined, createdAt: undefined, name: 'Abebe Kebede', email, phone: null, role: 'USER', language: 'en', calendar: 'gregorian' })
  assert.equal(await prisma.user.count({ where: { email } }), 1)

  const again = await proveEmail(email)
  assert.deepEqual([again.registered, again.firstName, again.pinLocked], [true, 'Abebe', false])
  assert.equal(code(await api.call('POST', '/auth/register', { proof: again.proof, name: 'Someone', pin: '135790' })), 'EMAIL_TAKEN')
  assert.equal(code(await api.call('POST', '/auth/register', { proof: 'x'.repeat(40), name: 'Someone', pin: '135790' })), 'VERIFY_AGAIN')
})

test('sign-in: email and PIN on a new device, no code; any spelling of the email; announced', async () => {
  const { email, user } = await register()
  const heard: string[] = []
  provider(api, 'core/queue/event-bus.service', EventBus).subscribe(SignedIn, `test.${email}`, async (event) => {
    if (event.userId === user.id) heard.push(event.device)
  })
  const res = await api.call('POST', '/auth/sign-in', { email: email.toUpperCase(), pin: PIN, device: 'Tecno Spark' })
  assert.equal(res.status, 200, JSON.stringify(res.data))
  assert.equal(res.data.user.id, user.id)
  assert.equal((await api.call('POST', '/auth/sign-in', { email, pin: PIN, device: 'Tecno Spark' })).status, 200, 'again, as often as needed')
  await waitFor(async () => heard.length === 2)
  assert.deepEqual(heard, ['Tecno Spark', 'Tecno Spark'])

  const sessions = provider(api, 'modules/auth/services/session.service', SessionService)
  const live = await prisma.session.findMany({ where: { userId: user.id, revokedAt: null } })
  assert.equal(live.length, 1, 'one phone at a time: each sign-in ends the one before')
  assert.deepEqual(await sessions.check(live[0].id, user.id), { role: 'USER' })
  assert.equal(await sessions.check(live[0].id, 'f4c1f7c4-0000-4000-8000-000000000000'), null)
})

test('sign-in: five wrong PINs lock it, even guessed in parallel; the answer never says how many are left', async () => {
  const { email } = await register()
  const one = await api.call('POST', '/auth/sign-in', { email, pin: '999999' })
  assert.deepEqual([one.status, code(one), one.data.error.message], [401, 'WRONG_EMAIL_OR_PIN', 'Email or PIN is not right.'])
  const results = await Promise.all(Array.from({ length: 10 }, () => api.call('POST', '/auth/sign-in', { email, pin: '999999' })))
  assert.equal(results.filter((res) => code(res) === 'WRONG_EMAIL_OR_PIN').length, 3)
  assert.equal(results.filter((res) => code(res) === 'PIN_LOCKED').length, 7)
  assert.equal(code(await api.call('POST', '/auth/sign-in', { email, pin: PIN })), 'PIN_LOCKED', 'even the right PIN')
  assert.equal((await proveEmail(email)).pinLocked, true)
})

test('sign-in: an unknown email and an admin get the same answer as a wrong PIN', async () => {
  const stranger = await api.call('POST', '/auth/sign-in', { email: newEmail(), pin: PIN })
  assert.deepEqual([stranger.status, code(stranger)], [401, 'WRONG_EMAIL_OR_PIN'])
  const { email } = await register()
  await prisma.user.update({ where: { email }, data: { role: 'SUPER_ADMIN' } })
  assert.equal(code(await api.call('POST', '/auth/sign-in', { email, pin: PIN })), 'WRONG_EMAIL_OR_PIN')
  const admin = await proveEmail(email)
  assert.equal(code(await api.call('POST', '/auth/pin/reset', { proof: admin.proof, pin: PIN })), 'USE_ADMIN_SIGN_IN')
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
