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
  assert.deepEqual(Object.keys(byName.data.items[0]).sort(), ['createdAt', 'email', 'id', 'name', 'phone', 'status'])
  assert.equal(byName.data.items[0].status, 'active')
  assert.equal(byName.data.nextCursor, null)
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
  const proof = (await helpers.proveEmail(other.email)).proof
  assert.equal(errorCode(await api.call('POST', '/auth/restore', { proof, pin: '739125' })), 'NOTHING_TO_RESTORE', 'an admin is not restored from the app')

  const invite = await admins.call('POST', '/auth/admin/invite', { name: 'Selam Admin', email: other.email }, me.accessToken)
  assert.equal(invite.status, 201, JSON.stringify(invite.data))
  const accepted = await admins.call('POST', '/auth/admin/invite/accept', { token: invite.data.devToken, password: 'a brand new password' })
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data))
  assert.equal(accepted.data.user.id, other.id, 'the same account is back')
  await admins.adminSignIn(other.email, 'a brand new password')
  assert.deepEqual(await actions(me.user.id), ['team.list', 'team.remove', 'team.list'])
})
