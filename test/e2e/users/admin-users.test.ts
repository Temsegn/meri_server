import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { adminHelpers } from '../../support/admin'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode, newPhone } from '../../support/auth'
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

const newAdmin = async () => admins.adminSignIn((await admins.createAdmin()).email)
const actions = async (actorId: string) => (await prisma.auditLog.findMany({ where: { actorId }, orderBy: { createdAt: 'asc' } })).map((row) => row.action)

test('users: search by name, email or any phone form, view account details only; app users are refused; every call is audited', async () => {
  const admin = await newAdmin()
  const user = await helpers.register()
  const name = `Tigist ${randomUUID().slice(0, 8)}`
  const phone = newPhone()
  await api.call('PATCH', '/me', { name, phone }, user.accessToken)

  const byName = await admins.call('GET', `/admin/users?search=${encodeURIComponent(name)}`, undefined, admin.accessToken)
  assert.equal(byName.status, 200, JSON.stringify(byName.data))
  assert.deepEqual(byName.data.items.map((item: { id: string }) => item.id), [user.user.id])
  assert.deepEqual(Object.keys(byName.data.items[0]).sort(), ['createdAt', 'email', 'id', 'name', 'phone', 'premiumUntil', 'status'])
  assert.deepEqual([byName.data.items[0].status, byName.data.items[0].premiumUntil, byName.data.total, byName.data.pages], ['active', null, 1, 1])
  const byPhone = await admins.call('GET', `/admin/users?search=0${phone.slice(4)}`, undefined, admin.accessToken)
  assert.ok(byPhone.data.items.some((item: { id: string }) => item.id === user.user.id), 'a local 09… number finds +2519…')
  const byEmail = await admins.call('GET', `/admin/users?search=${encodeURIComponent(user.email.toUpperCase())}`, undefined, admin.accessToken)
  assert.deepEqual(byEmail.data.items.map((item: { id: string }) => item.id), [user.user.id], 'any case')

  const view = await admins.call('GET', `/admin/users/${user.user.id}`, undefined, admin.accessToken)
  assert.equal(view.status, 200)
  assert.deepEqual(Object.keys(view.data).sort(), ['calendar', 'createdAt', 'deletedAt', 'email', 'id', 'language', 'name', 'phone', 'role', 'status', 'suspendReason', 'suspendedAt'])
  assert.equal(errorCode(await admins.call('GET', `/admin/users/${randomUUID()}`, undefined, admin.accessToken)), 'USER_NOT_FOUND')
  assert.equal(errorCode(await admins.call('GET', '/admin/users/not-an-id', undefined, admin.accessToken)), 'VALIDATION')
  assert.equal(errorCode(await api.call('GET', '/admin/users', undefined, user.accessToken)), 'FORBIDDEN')

  assert.deepEqual(await actions(admin.user.id), ['users.list', 'users.list', 'users.list', 'users.view'])
  const search = await prisma.auditLog.findFirst({ where: { actorId: admin.user.id, action: 'users.list' }, orderBy: { createdAt: 'asc' } })
  assert.deepEqual(search?.detail, { search: name })
})

test('users: filters, their counts and pages; deleted accounts only by searching', async () => {
  const admin = await newAdmin()
  const word = `Kin${randomUUID().slice(0, 8)}`
  const people = await Promise.all(Array.from({ length: 4 }, () => helpers.register()))
  await prisma.user.updateMany({ where: { id: { in: people.map((one) => one.user.id) } }, data: { name: `${word} 50%` } })
  const [premium, suspended, gone, free] = people.map((one) => one.user.id)
  await admins.call('POST', `/admin/users/${premium}/premium`, { months: 1, reason: 'A gift' }, admin.accessToken)
  await admins.call('POST', `/admin/users/${suspended}/status`, { status: 'suspended', reason: 'Spam' }, admin.accessToken)
  await prisma.user.update({ where: { id: gone }, data: { deletedAt: new Date() } })
  const list = async (query: string) => (await admins.call('GET', `/admin/users?${query}`, undefined, admin.accessToken)).data
  const ids = (page: { items: { id: string }[] }) => page.items.map((item) => item.id)

  const all = await list(`search=${word}`)
  assert.deepEqual(all.counts, { all: 4, premium: 1, free: 1, suspended: 1 })
  assert.equal(all.items.find((item: { id: string }) => item.id === gone).status, 'deleted')
  assert.deepEqual([ids(await list(`search=${word}&show=premium`)), ids(await list(`search=${word}&show=free`)), ids(await list(`search=${word}&show=suspended`))], [[premium], [free], [suspended]])
  assert.equal((await list(`search=${encodeURIComponent(`${word} 5_%`)}`)).total, 0, '% and _ are only letters')
  assert.equal((await list(`search=${word}&page=2`)).items.length, 0)
  const everyone = await list('show=all')
  assert.ok(!ids(everyone).includes(gone))
  assert.equal(everyone.pages, Math.ceil(everyone.total / 50))
})

test('suspend: refused at once on every device, sign-in says why; reactivating lets them back', async () => {
  const admin = await newAdmin()
  const user = await helpers.register()
  const status = (body: unknown, id = user.user.id) => admins.call('POST', `/admin/users/${id}/status`, body, admin.accessToken)

  assert.equal(errorCode(await status({ status: 'suspended' })), 'VALIDATION', 'a reason is required')
  const suspended = await status({ status: 'suspended', reason: 'Spam messages' })
  assert.equal(suspended.status, 200, JSON.stringify(suspended.data))
  assert.deepEqual([suspended.data.status, suspended.data.suspendReason], ['suspended', 'Spam messages'])

  assert.equal(errorCode(await api.call('GET', '/me', undefined, user.accessToken)), 'UNAUTHENTICATED', 'at once')
  await waitFor(async () => (await api.call('POST', '/auth/refresh', { refreshToken: user.refreshToken })).status === 401)
  const back = (await helpers.proveEmail(user.email)) as { proof: string; suspended?: boolean }
  assert.equal(back.suspended, true)
  assert.equal(errorCode(await api.call('POST', '/auth/sign-in', { email: user.email, pin: '000000' })), 'WRONG_EMAIL_OR_PIN', 'told only after the right PIN')
  const refused = await api.call('POST', '/auth/sign-in', { email: user.email, pin: '258036' })
  assert.deepEqual([errorCode(refused), refused.data.error.message], ['ACCOUNT_SUSPENDED', 'Your account is suspended: Spam messages'])
  assert.equal(errorCode(await status({ status: 'suspended', reason: 'Testing admins' }, (await newAdmin()).user.id)), 'USE_ADMIN_TEAM', 'admins are removed, not suspended')

  assert.equal((await status({ status: 'active' })).data.status, 'active')
  await helpers.signIn(user.email, '258036', 'Test phone')
  assert.deepEqual(await actions(admin.user.id), ['users.suspend', 'users.reactivate'])
})

test('team: list admins; remove one (never yourself); their access ends; inviting them again brings them back', async () => {
  const me = await newAdmin()
  const other = await admins.createAdmin()
  const otherSession = await admins.adminSignIn(other.email)
  const team = async () => (await admins.call('GET', '/admin/team', undefined, me.accessToken)).data.items.map((item: { id: string }) => item.id)

  const ids = await team()
  assert.ok(ids.includes(me.user.id) && ids.includes(other.id))
  assert.equal(errorCode(await admins.call('POST', `/admin/team/${me.user.id}/remove`, undefined, me.accessToken)), 'CANNOT_REMOVE_SELF')
  const appUser = await helpers.register()
  assert.equal(errorCode(await admins.call('POST', `/admin/team/${appUser.user.id}/remove`, undefined, me.accessToken)), 'USER_NOT_FOUND', 'only admins')

  assert.equal((await admins.call('POST', `/admin/team/${other.id}/remove`, undefined, me.accessToken)).status, 204)
  assert.equal(errorCode(await api.call('GET', '/me', undefined, otherSession.accessToken)), 'UNAUTHENTICATED')
  assert.equal(errorCode(await admins.call('POST', '/auth/admin/sign-in', { email: other.email, password: 'correct horse battery' })), 'INVALID_CREDENTIALS')
  assert.equal((await team()).includes(other.id), false)
  const invited = await admins.call('POST', '/auth/admin/invite', { email: 'hana.g+x1@example.com' }, me.accessToken)
  assert.equal(invited.status, 201, JSON.stringify(invited.data))
  const waiting = (await admins.call('GET', '/admin/team', undefined, me.accessToken)).data.items.find((item: { email: string }) => item.email === 'hana.g+x1@example.com')
  assert.deepEqual([waiting.status, waiting.name, waiting.actions], ['invited', 'Hana G X', 0], 'the name comes from the email')
  assert.equal((await admins.call('POST', `/auth/admin/invite/${waiting.id}/cancel`, undefined, me.accessToken)).status, 204)
  assert.equal(errorCode(await admins.call('POST', `/auth/admin/invite/${waiting.id}/cancel`, undefined, me.accessToken)), 'NOT_FOUND', 'once')
  assert.equal(errorCode(await admins.call('POST', '/auth/admin/invite/accept', { token: invited.data.devToken, password: 'a brand new password' })), 'INVITE_INVALID')
  assert.equal((await team()).includes(waiting.id), false)
  assert.equal(errorCode(await admins.call('POST', '/auth/admin/invite', { email: appUser.email }, me.accessToken)), 'EMAIL_TAKEN', 'an app user is not turned into an admin')
  const proof = (await helpers.proveEmail(other.email)).proof
  assert.equal(errorCode(await api.call('POST', '/auth/restore', { proof, pin: '739125' })), 'NOTHING_TO_RESTORE', 'an admin is not restored from the app')

  const invite = await admins.call('POST', '/auth/admin/invite', { name: 'Selam Admin', email: other.email }, me.accessToken)
  assert.equal(invite.status, 201, JSON.stringify(invite.data))
  const accepted = await admins.call('POST', '/auth/admin/invite/accept', { token: invite.data.devToken, password: 'a brand new password' })
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data))
  assert.equal(accepted.data.user.id, other.id, 'the same account is back')
  await admins.adminSignIn(other.email, 'a brand new password')
  assert.deepEqual((await actions(me.user.id)).filter((action) => action !== 'team.list'), ['team.remove', 'team.invite', 'team.cancel-invite', 'team.invite'])
  const mine = (await admins.call('GET', '/admin/team', undefined, me.accessToken)).data.items.find((item: { id: string }) => item.id === me.user.id)
  assert.deepEqual([mine.actions, mine.last.action], [4, 'team.invite'])
})
