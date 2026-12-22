import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { MailService } from '../../../src/core/mail/mail.service'
import { HashingService } from '../../../src/core/security/hashing.service'
import { AuthCleanupJob } from '../../../src/modules/auth/jobs/auth-cleanup.job'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode, newPhone } from '../../support/auth'
import { waitFor } from '../../support/wait'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
})
after(() => api.app.close())

const PASSWORD = 'correct horse battery'
const newEmail = () => `admin-${randomUUID()}@test.meri`
/** Admin routes allow 20 calls a minute per IP; each call here comes from its own address, except in the limit test. */
const anyIp = () => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`
const call = (method: string, path: string, body?: unknown, token?: string) => api.call(method, path, body, token, anyIp())

async function createAdmin(password = PASSWORD) {
  const passwordHash = await provider(api, 'core/security/hashing.service', HashingService).hash(password)
  const email = newEmail()
  const admin = await prisma.user.create({ data: { name: 'Selam Admin', email, phone: newPhone(), role: 'SUPER_ADMIN', credential: { create: { passwordHash } } } })
  return { ...admin, email }
}

async function adminSignIn(email: string, password = PASSWORD) {
  await helpers.forgetCodes((await prisma.user.findUniqueOrThrow({ where: { email } })).phone)
  const first = await call('POST', '/auth/admin/sign-in', { email, password })
  assert.equal(first.status, 200, JSON.stringify(first.data))
  const second = await call('POST', '/auth/admin/sign-in/verify', { challenge: first.data.challenge, code: first.data.devCode, device: 'Admin laptop' })
  assert.equal(second.status, 200, JSON.stringify(second.data))
  return second.data as { user: { id: string; email: string; role: string }; accessToken: string; refreshToken: string }
}

test('sign-in: password, then an SMS code to the admin’s phone, then a 12-hour session', async () => {
  const admin = await createAdmin()
  assert.equal(errorCode(await call('POST', '/auth/admin/sign-in', { email: admin.email, password: 'wrong password!' })), 'INVALID_CREDENTIALS')
  assert.equal(errorCode(await call('POST', '/auth/admin/sign-in', { email: newEmail(), password: PASSWORD })), 'INVALID_CREDENTIALS', 'same answer for unknown emails')

  const first = await call('POST', '/auth/admin/sign-in', { email: admin.email.toUpperCase(), password: PASSWORD })
  assert.equal(first.status, 200)
  assert.equal(first.data.maskedPhone, `${admin.phone.slice(0, 5)}••••••${admin.phone.slice(-2)}`)
  assert.equal(errorCode(await call('POST', '/auth/admin/sign-in/verify', { challenge: first.data.challenge, code: first.data.devCode === '000000' ? '111111' : '000000' })), 'WRONG_CODE')
  assert.equal(errorCode(await call('POST', '/auth/admin/sign-in/verify', { challenge: 'x'.repeat(40), code: first.data.devCode })), 'SIGN_IN_AGAIN')

  const signedIn = await call('POST', '/auth/admin/sign-in/verify', { challenge: first.data.challenge, code: first.data.devCode, device: 'Admin laptop' })
  assert.equal(signedIn.status, 200)
  assert.deepEqual(
    { ...signedIn.data.user, id: undefined, createdAt: undefined },
    { id: undefined, createdAt: undefined, name: 'Selam Admin', phone: admin.phone, role: 'SUPER_ADMIN', email: admin.email, language: 'en', calendar: 'gregorian' },
  )
  const session = await prisma.session.findFirstOrThrow({ where: { userId: admin.id } })
  const hours = (session.expiresAt!.getTime() - Date.now()) / 3_600_000
  assert.ok(hours > 11.9 && hours <= 12, `${hours} hours`)
  assert.equal(errorCode(await call('POST', '/auth/admin/sign-in/verify', { challenge: first.data.challenge, code: first.data.devCode })), 'CODE_EXPIRED', 'a code works once')
})

test('sign-in: five wrong passwords lock the admin, even in parallel; app users can’t use it', async () => {
  const admin = await createAdmin()
  const tries = await Promise.all(Array.from({ length: 8 }, () => call('POST', '/auth/admin/sign-in', { email: admin.email, password: 'wrong password!' })))
  assert.equal(tries.filter((res) => errorCode(res) === 'INVALID_CREDENTIALS').length, 5)
  assert.equal(tries.filter((res) => errorCode(res) === 'ACCOUNT_LOCKED').length, 3)
  assert.equal(errorCode(await call('POST', '/auth/admin/sign-in', { email: admin.email, password: PASSWORD })), 'ACCOUNT_LOCKED')

  const user = await helpers.register()
  assert.equal(errorCode(await call('POST', '/auth/admin/invite', { name: 'X', email: newEmail(), phone: newPhone() }, user.accessToken)), 'FORBIDDEN')
  const proof = (await helpers.proveNumber(admin.phone)).proof
  assert.equal(errorCode(await call('POST', '/auth/sign-in', { proof, pin: '2580' })), 'USE_ADMIN_SIGN_IN')
})

test('admin sessions end after 12 hours', async () => {
  const admin = await createAdmin()
  const { accessToken, refreshToken } = await adminSignIn(admin.email)
  await prisma.session.updateMany({ where: { userId: admin.id }, data: { expiresAt: new Date(Date.now() - 1_000) } })
  assert.equal(errorCode(await call('GET', '/auth/sessions', undefined, accessToken)), 'UNAUTHENTICATED')
  assert.equal(errorCode(await call('POST', '/auth/refresh', { refreshToken })), 'SESSION_ENDED')
})

test('invite: the link proves the email, an SMS proves the phone, then the admin exists and is signed in', async () => {
  const inviter = await adminSignIn((await createAdmin()).email)
  const email = newEmail()
  const phone = newPhone()
  assert.equal(errorCode(await call('POST', '/auth/admin/invite', { name: 'New Admin', email, phone: 'bad' }, inviter.accessToken)), 'VALIDATION')
  const taken = await helpers.register()
  assert.equal(errorCode(await call('POST', '/auth/admin/invite', { name: 'New Admin', email, phone: taken.phone }, inviter.accessToken)), 'PHONE_TAKEN')

  const invite = await call('POST', '/auth/admin/invite', { name: 'New Admin', email, phone }, inviter.accessToken)
  assert.equal(invite.status, 201, JSON.stringify(invite.data))
  const token = invite.data.devToken

  const otherNumber = (await helpers.proveNumber(newPhone())).proof
  assert.equal(errorCode(await call('POST', '/auth/admin/invite/accept', { token, proof: otherNumber, password: PASSWORD })), 'PHONE_MISMATCH')
  const { proof } = await helpers.proveNumber(phone)
  assert.equal(errorCode(await call('POST', '/auth/admin/invite/accept', { token, proof, password: 'short' })), 'VALIDATION')
  const accepted = await call('POST', '/auth/admin/invite/accept', { token, proof, password: PASSWORD, device: 'New laptop' })
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data))
  assert.deepEqual([accepted.data.user.email, accepted.data.user.role], [email, 'SUPER_ADMIN'])
  assert.equal(errorCode(await call('POST', '/auth/admin/invite/accept', { token, proof, password: PASSWORD })), 'INVITE_INVALID', 'a link works once')

  await adminSignIn(email)
})

test('invite again: resets a forgotten password, unlocks, and signs out the old sessions', async () => {
  const inviter = await adminSignIn((await createAdmin()).email)
  const admin = await createAdmin()
  const old = await adminSignIn(admin.email)
  for (let i = 0; i < 5; i++) await call('POST', '/auth/admin/sign-in', { email: admin.email, password: 'wrong password!' })

  const first = await call('POST', '/auth/admin/invite', { name: 'Selam Admin', email: admin.email, phone: admin.phone }, inviter.accessToken)
  const second = await call('POST', '/auth/admin/invite', { name: 'Selam Admin', email: admin.email, phone: admin.phone }, inviter.accessToken)
  const { proof } = await helpers.proveNumber(admin.phone)
  assert.equal(errorCode(await call('POST', '/auth/admin/invite/accept', { token: first.data.devToken, proof, password: 'a brand new password' })), 'INVITE_INVALID', 'only the latest link works')
  const accepted = await call('POST', '/auth/admin/invite/accept', { token: second.data.devToken, proof, password: 'a brand new password' })
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data))
  assert.equal(accepted.data.user.id, admin.id)
  assert.equal(errorCode(await call('GET', '/auth/sessions', undefined, old.accessToken)), 'UNAUTHENTICATED')
  await adminSignIn(admin.email, 'a brand new password')
})

/** The background job that mails a reset link has run for this email. */
const resetJobDone = (email: string) =>
  waitFor(async () => (await prisma.job.count({ where: { type: 'auth.admin-password-reset', payload: { path: ['email'], equals: email } } })) === 0)

test('forgot password: same answer for every email; the emailed link plus an SMS code set a new password', async () => {
  const mail = provider(api, 'core/mail/mail.service', MailService)
  const sent: { to: string; text: string }[] = []
  const send = mail.send.bind(mail)
  mail.send = async (message) => {
    sent.push(message)
    return send(message)
  }
  try {
    const admin = await createAdmin()
    const old = await adminSignIn(admin.email)
    for (let i = 0; i < 5; i++) await call('POST', '/auth/admin/sign-in', { email: admin.email, password: 'wrong password!' })
    const appUser = await helpers.register()
    const appUserEmail = newEmail()
    await prisma.user.update({ where: { id: appUser.user.id }, data: { email: appUserEmail } })
    const stranger = newEmail()

    const emails = [...Array(5).fill(admin.email), stranger, appUserEmail]
    const answers = await Promise.all(emails.map((email) => call('POST', '/auth/admin/password/forgot', { email })))
    assert.deepEqual(answers.map((res) => [res.status, res.data]), Array(7).fill([202, null]), 'nobody learns who is an admin, or about the limit')
    await Promise.all([admin.email, stranger, appUserEmail].map(resetJobDone))
    assert.deepEqual(sent.map((message) => message.to), Array(3).fill(admin.email), '3 emails an hour, only to the admin, even when asked 5 times at once')

    const [first, , token] = sent.map((message) => /token=([\w-]+)/.exec(message.text)?.[1])
    assert.ok(first && token)
    const proofForOld = (await helpers.proveNumber(admin.phone)).proof
    assert.equal(errorCode(await call('POST', '/auth/admin/invite/accept', { token: first, proof: proofForOld, password: 'a brand new password' })), 'INVITE_INVALID', 'only the latest link works')
    const otherNumber = (await helpers.proveNumber(newPhone())).proof
    assert.equal(errorCode(await call('POST', '/auth/admin/invite/accept', { token, proof: otherNumber, password: 'a brand new password' })), 'PHONE_MISMATCH', 'the link alone is not enough')
    const { proof } = await helpers.proveNumber(admin.phone)
    const reset = await call('POST', '/auth/admin/invite/accept', { token, proof, password: 'a brand new password', device: 'Admin laptop' })
    assert.equal(reset.status, 200, JSON.stringify(reset.data))
    assert.equal(reset.data.user.id, admin.id)
    assert.equal(errorCode(await call('GET', '/auth/sessions', undefined, old.accessToken)), 'UNAUTHENTICATED', 'old sessions end')
    assert.equal(errorCode(await call('POST', '/auth/admin/invite/accept', { token, proof, password: 'another new password' })), 'INVITE_INVALID', 'a link works once')
    await adminSignIn(admin.email, 'a brand new password')
  } finally {
    mail.send = MailService.prototype.send.bind(mail)
  }
})

test('password change: needs the current password; other sessions are signed out', async () => {
  const admin = await createAdmin()
  const here = await adminSignIn(admin.email)
  const there = await adminSignIn(admin.email)
  const wrong = await call('POST', '/auth/admin/password/change', { currentPassword: 'wrong password!', newPassword: 'another long password' }, here.accessToken)
  assert.deepEqual([wrong.status, errorCode(wrong)], [400, 'WRONG_PASSWORD'], 'signed in: 400, so the site keeps the session')
  assert.equal((await call('POST', '/auth/admin/password/change', { currentPassword: PASSWORD, newPassword: 'another long password' }, here.accessToken)).status, 204)
  assert.equal((await call('GET', '/auth/sessions', undefined, here.accessToken)).status, 200)
  assert.equal(errorCode(await call('GET', '/auth/sessions', undefined, there.accessToken)), 'UNAUTHENTICATED')
  await adminSignIn(admin.email, 'another long password')
})

test('confirm: a signed-in admin confirms with the password, not a PIN', async () => {
  const admin = await adminSignIn((await createAdmin()).email)
  assert.equal(errorCode(await call('POST', '/auth/confirm', { pin: '2580' }, admin.accessToken)), 'VALIDATION')
  const wrong = await call('POST', '/auth/confirm', { password: 'wrong password!' }, admin.accessToken)
  assert.deepEqual([wrong.status, errorCode(wrong)], [400, 'WRONG_PASSWORD'])
  const right = await call('POST', '/auth/confirm', { password: PASSWORD }, admin.accessToken)
  assert.equal(right.status, 200, JSON.stringify(right.data))
  assert.equal(right.data.expiresInSeconds, 300)
  assert.equal(errorCode(await call('POST', '/me/delete', { confirmToken: right.data.confirmToken }, admin.accessToken)), 'USE_ADMIN_TEAM', 'admins are removed by another admin')
})

test('cleanup removes old codes and long-ended sessions, and keeps live ones', async () => {
  const user = await helpers.register()
  const old = new Date(Date.now() - 40 * 86_400_000)
  await prisma.phoneCode.updateMany({ where: { phone: user.phone }, data: { createdAt: old } })
  const ended = await prisma.session.create({ data: { userId: user.user.id, device: 'Old phone', refreshHash: randomUUID(), revokedAt: old } })
  await provider(api, 'modules/auth/jobs/auth-cleanup.job', AuthCleanupJob).run()
  assert.equal(await prisma.phoneCode.count({ where: { phone: user.phone } }), 0)
  assert.equal(await prisma.session.count({ where: { id: ended.id } }), 0)
  assert.equal(await prisma.session.count({ where: { userId: user.user.id } }), 1, 'the live session stays')
  assert.equal(await prisma.job.count({ where: { type: 'auth.cleanup', failedAt: null } }), 1, 'the next run is scheduled')
})

test('admin routes allow 20 calls a minute from one IP', async () => {
  const ip = anyIp()
  const statuses = await Promise.all(Array.from({ length: 22 }, () => api.call('POST', '/auth/admin/sign-in', { email: newEmail(), password: PASSWORD }, undefined, ip)))
  assert.equal(statuses.filter((res) => res.status === 401).length, 20)
  assert.equal(statuses.filter((res) => errorCode(res) === 'TOO_MANY_REQUESTS').length, 2)
  assert.equal((await api.call('POST', '/auth/admin/sign-in', { email: newEmail(), password: PASSWORD }, undefined, anyIp())).status, 401, 'other IPs are not affected')
})
