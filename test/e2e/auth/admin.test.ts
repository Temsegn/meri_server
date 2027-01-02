import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { MailService } from '../../../src/core/mail/mail.service'
import { AuthCleanupJob } from '../../../src/modules/auth/jobs/auth-cleanup.job'
import { provider, startApi, type TestApi } from '../../support/app'
import { ADMIN_PASSWORD, adminHelpers, anyIp, newEmail } from '../../support/admin'
import { authHelpers, errorCode, PIN } from '../../support/auth'
import { waitFor } from '../../support/wait'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
let admins: ReturnType<typeof adminHelpers>
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
  admins = adminHelpers(api, prisma, helpers)
})
after(() => api.app.close())

const PASSWORD = ADMIN_PASSWORD
const call: ReturnType<typeof adminHelpers>['call'] = (...args) => admins.call(...args)
const createAdmin: ReturnType<typeof adminHelpers>['createAdmin'] = (...args) => admins.createAdmin(...args)
const adminSignIn: ReturnType<typeof adminHelpers>['adminSignIn'] = (...args) => admins.adminSignIn(...args)

test('sign-in: password, then a code emailed to the admin, every time, then a 12-hour session', async () => {
  const admin = await createAdmin()
  assert.equal(errorCode(await call('POST', '/auth/admin/sign-in', { email: admin.email, password: 'wrong password!' })), 'INVALID_CREDENTIALS')
  assert.equal(errorCode(await call('POST', '/auth/admin/sign-in', { email: newEmail(), password: PASSWORD })), 'INVALID_CREDENTIALS', 'same answer for unknown emails')

  const first = await call('POST', '/auth/admin/sign-in', { email: admin.email.toUpperCase(), password: PASSWORD })
  assert.equal(first.status, 200)
  const [name, domain] = admin.email.split('@')
  assert.equal(first.data.maskedEmail, `${name.slice(0, 2)}${'•'.repeat(name.length - 2)}@${domain}`)
  assert.match(first.data.devCode, /^\d{6}$/)
  assert.equal(errorCode(await call('POST', '/auth/admin/sign-in/verify', { challenge: first.data.challenge, code: first.data.devCode === '000000' ? '111111' : '000000' })), 'WRONG_CODE')
  assert.equal(errorCode(await call('POST', '/auth/admin/sign-in/verify', { challenge: 'x'.repeat(40), code: first.data.devCode })), 'SIGN_IN_AGAIN')

  const signedIn = await call('POST', '/auth/admin/sign-in/verify', { challenge: first.data.challenge, code: first.data.devCode, device: 'Admin laptop' })
  assert.equal(signedIn.status, 200)
  assert.deepEqual(
    { ...signedIn.data.user, id: undefined, createdAt: undefined },
    { id: undefined, createdAt: undefined, name: 'Selam Admin', phone: null, role: 'SUPER_ADMIN', email: admin.email, language: 'en', calendar: 'gregorian' },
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
  assert.equal(errorCode(await call('POST', '/auth/admin/invite', { name: 'X', email: newEmail() }, user.accessToken)), 'FORBIDDEN')
  assert.equal(errorCode(await call('POST', '/auth/sign-in', { email: admin.email, pin: PIN })), 'WRONG_EMAIL_OR_PIN', 'admins don’t sign in to the app')
})

test('admin sessions end after 12 hours', async () => {
  const admin = await createAdmin()
  const { accessToken, refreshToken } = await adminSignIn(admin.email)
  await prisma.session.updateMany({ where: { userId: admin.id }, data: { expiresAt: new Date(Date.now() - 1_000) } })
  assert.equal(errorCode(await call('GET', '/auth/sessions', undefined, accessToken)), 'UNAUTHENTICATED')
  assert.equal(errorCode(await call('POST', '/auth/refresh', { refreshToken })), 'SESSION_ENDED')
})

test('an admin is signed out after 20 minutes without a request; working keeps the session', async () => {
  const admin = await createAdmin()
  const { accessToken, refreshToken } = await adminSignIn(admin.email)
  const quietFor = (minutes: number) => prisma.session.updateMany({ where: { userId: admin.id }, data: { lastUsedAt: new Date(Date.now() - minutes * 60_000) } })
  const ask = () => call('GET', '/admin/team', undefined, accessToken)

  await quietFor(19)
  assert.equal((await ask()).status, 200)
  const { lastUsedAt } = await prisma.session.findFirstOrThrow({ where: { userId: admin.id } })
  assert.ok(Date.now() - lastUsedAt.getTime() < 60_000, 'a request counts as use')

  await quietFor(21)
  assert.equal(errorCode(await ask()), 'UNAUTHENTICATED')
  assert.equal(errorCode(await call('POST', '/auth/refresh', { refreshToken })), 'SESSION_ENDED')
})

test('invite: the emailed link proves the address; the admin sets a password and is signed in', async () => {
  const inviter = await adminSignIn((await createAdmin()).email)
  const email = newEmail()
  assert.equal(errorCode(await call('POST', '/auth/admin/invite', { name: 'New Admin', email: 'bad' }, inviter.accessToken)), 'VALIDATION')

  const invite = await call('POST', '/auth/admin/invite', { name: 'New Admin', email }, inviter.accessToken)
  assert.equal(invite.status, 201, JSON.stringify(invite.data))
  const token = invite.data.devToken

  assert.equal(errorCode(await call('POST', '/auth/admin/invite/accept', { token, password: '' })), 'VALIDATION')
  assert.equal(errorCode(await call('POST', '/auth/admin/invite/accept', { token: 'x'.repeat(40), password: PASSWORD })), 'INVITE_INVALID')
  const accepted = await call('POST', '/auth/admin/invite/accept', { token, password: PASSWORD, device: 'New laptop' })
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data))
  assert.deepEqual([accepted.data.user.email, accepted.data.user.role, accepted.data.user.phone], [email, 'SUPER_ADMIN', null])
  assert.equal(errorCode(await call('POST', '/auth/admin/invite/accept', { token, password: PASSWORD })), 'INVITE_INVALID', 'a link works once')

  await adminSignIn(email)
})

test('invite again: resets a forgotten password, unlocks, and signs out the old sessions', async () => {
  const inviter = await adminSignIn((await createAdmin()).email)
  const admin = await createAdmin()
  const old = await adminSignIn(admin.email)
  for (let i = 0; i < 5; i++) await call('POST', '/auth/admin/sign-in', { email: admin.email, password: 'wrong password!' })

  const first = await call('POST', '/auth/admin/invite', { name: 'Selam Admin', email: admin.email }, inviter.accessToken)
  const second = await call('POST', '/auth/admin/invite', { name: 'Selam Admin', email: admin.email }, inviter.accessToken)
  assert.equal(errorCode(await call('POST', '/auth/admin/invite/accept', { token: first.data.devToken, password: 'a brand new password' })), 'INVITE_INVALID', 'only the latest link works')
  const accepted = await call('POST', '/auth/admin/invite/accept', { token: second.data.devToken, password: 'a brand new password' })
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data))
  assert.equal(accepted.data.user.id, admin.id)
  assert.equal(errorCode(await call('GET', '/auth/sessions', undefined, old.accessToken)), 'UNAUTHENTICATED')
  await adminSignIn(admin.email, 'a brand new password')
})

/** The background job that emails a reset code has run for this email. */
const resetJobDone = (email: string) =>
  waitFor(async () => (await prisma.job.count({ where: { type: 'auth.admin-password-reset', payload: { path: ['email'], equals: email } } })) === 0)

test('forgot password: same answer for every email; the emailed code sets a new password, and signing in needs a new code', async () => {
  const mail = provider(api, 'core/mail/mail.service', MailService)
  const sent: { to: string; text: string }[] = []
  const send = mail.send
  const admin = await createAdmin()
  const old = await adminSignIn(admin.email)
  /** Codes are one a minute; this is later. */
  const later = () => prisma.emailCode.updateMany({ where: { email: admin.email }, data: { createdAt: new Date(Date.now() - 120_000) } })
  await later()
  for (let i = 0; i < 5; i++) await call('POST', '/auth/admin/sign-in', { email: admin.email, password: 'wrong password!' })
  const appUser = await helpers.register()
  const appUserEmail = newEmail()
  await prisma.user.update({ where: { id: appUser.user.id }, data: { email: appUserEmail } })
  const stranger = newEmail()
  mail.send = async (message) => {
    sent.push(message)
    return send.call(mail, message)
  }
  try {
    const emails = [...Array(5).fill(admin.email), stranger, appUserEmail]
    const answers = await Promise.all(emails.map((email) => call('POST', '/auth/admin/password/forgot', { email })))
    assert.deepEqual(answers.map((res) => [res.status, res.data]), Array(7).fill([202, null]), 'nobody learns who is an admin, or about the limit')
    await Promise.all([admin.email, stranger, appUserEmail].map(resetJobDone))
    assert.deepEqual(sent.map((message) => message.to), [admin.email], 'one code, only to the admin, even when asked 5 times at once')
  } finally {
    mail.send = send
  }
  const code = /\b\d{6}\b/.exec(sent[0].text)![0]
  const newPassword = 'abc' // any length
  const verify = (email: string, tryCode: string) => call('POST', '/auth/admin/password/verify', { email, code: tryCode })
  const reset = (proof: string, password = newPassword) => call('POST', '/auth/admin/password/reset', { proof, newPassword: password })

  const wrong = await verify(admin.email, code === '000000' ? '111111' : '000000')
  assert.deepEqual([wrong.status, errorCode(wrong)], [400, 'RESET_CODE_INVALID'])
  assert.equal(errorCode(await verify(stranger, code)), 'RESET_CODE_INVALID', 'the same answer for an unknown email')
  assert.equal(errorCode(await verify(appUserEmail, code)), 'RESET_CODE_INVALID', 'the same answer for an app user')
  const { proof } = (await verify(admin.email, code)).data
  assert.equal(errorCode(await verify(admin.email, code)), 'RESET_CODE_INVALID', 'a code works once')

  assert.equal(errorCode(await reset(proof, '')), 'VALIDATION')
  assert.equal(errorCode(await reset('x'.repeat(40))), 'VERIFY_AGAIN')
  const done = await reset(proof)
  assert.deepEqual([done.status, done.data], [204, null], 'no tokens: the admin still signs in')
  assert.equal(errorCode(await call('GET', '/auth/sessions', undefined, old.accessToken)), 'UNAUTHENTICATED', 'old sessions end')
  assert.equal(errorCode(await reset(proof, 'another one')), 'VERIFY_AGAIN', 'a proof works once')
  await later()
  await adminSignIn(admin.email, newPassword)
})

test('forgot password: five wrong codes end the code', async () => {
  const admin = await createAdmin()
  const { data } = await call('POST', '/auth/admin/sign-in', { email: admin.email, password: PASSWORD })
  const wrong = data.devCode === '000000' ? '111111' : '000000'
  const verify = (code: string) => call('POST', '/auth/admin/password/verify', { email: admin.email, code })
  await Promise.all(Array.from({ length: 5 }, () => verify(wrong)))
  assert.equal(errorCode(await verify(data.devCode)), 'RESET_CODE_INVALID')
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
  assert.equal(errorCode(await call('POST', '/auth/confirm', { pin: '258036' }, admin.accessToken)), 'VALIDATION')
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
  await prisma.emailCode.updateMany({ where: { email: user.email }, data: { createdAt: old } })
  const ended = await prisma.session.create({ data: { userId: user.user.id, device: 'Old phone', refreshHash: randomUUID(), revokedAt: old } })
  await provider(api, 'modules/auth/jobs/auth-cleanup.job', AuthCleanupJob).run()
  assert.equal(await prisma.emailCode.count({ where: { email: user.email } }), 0)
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
