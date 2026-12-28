import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode, newPhone } from '../../support/auth'
import { waitFor } from '../../support/wait'

let api: TestApi
let helpers: ReturnType<typeof authHelpers>
before(async () => {
  api = await startApi()
  helpers = authHelpers(api, provider(api, 'core/database/prisma.service', PrismaService))
})
after(() => api.app.close())

test('profile: read it, then change name, language and calendar', async () => {
  const user = await helpers.register()
  const me = await api.call('GET', '/me', undefined, user.accessToken)
  assert.equal(me.status, 200)
  assert.deepEqual(Object.keys(me.data).sort(), ['calendar', 'createdAt', 'email', 'id', 'language', 'name', 'phone', 'role'])
  assert.deepEqual([me.data.language, me.data.calendar], ['en', 'gregorian'], 'English and Gregorian by default')

  assert.equal(errorCode(await api.call('PATCH', '/me', {}, user.accessToken)), 'VALIDATION')
  assert.equal(errorCode(await api.call('PATCH', '/me', { language: 'fr' }, user.accessToken)), 'VALIDATION')
  const changed = await api.call('PATCH', '/me', { name: '  Selam Tesfaye ', language: 'am', calendar: 'ethiopian' }, user.accessToken)
  assert.equal(changed.status, 200, JSON.stringify(changed.data))
  assert.deepEqual([changed.data.name, changed.data.language, changed.data.calendar], ['Selam Tesfaye', 'am', 'ethiopian'])
})

test('delete: needs a fresh confirm; the account disappears at once; signing up again restores it with its data', async () => {
  const user = await helpers.register()
  const elsewhere = await helpers.signIn(user.email, '258036', 'Other phone')
  await api.call('PATCH', '/me', { name: 'Hanna Girma', language: 'am' }, user.accessToken)

  assert.equal(errorCode(await api.call('POST', '/me/delete', { confirmToken: 'x'.repeat(40) }, user.accessToken)), 'CONFIRM_AGAIN')
  const { confirmToken } = (await api.call('POST', '/auth/confirm', { pin: '258036' }, user.accessToken)).data
  assert.equal((await api.call('POST', '/me/delete', { confirmToken }, user.accessToken)).status, 204)

  assert.equal(errorCode(await api.call('GET', '/me', undefined, user.accessToken)), 'UNAUTHENTICATED', 'refused at once')
  assert.equal(errorCode(await api.call('GET', '/me', undefined, elsewhere.accessToken)), 'UNAUTHENTICATED', 'on every device')
  await waitFor(async () => (await api.call('POST', '/auth/refresh', { refreshToken: elsewhere.refreshToken })).status === 401)

  assert.equal(errorCode(await api.call('POST', '/auth/sign-in', { email: user.email, pin: '111111' })), 'WRONG_EMAIL_OR_PIN', 'nothing told without the PIN')
  assert.equal(errorCode(await api.call('POST', '/auth/sign-in', { email: user.email, pin: '258036' })), 'ACCOUNT_DELETED', 'the right PIN learns it')
  const back = await helpers.proveEmail(user.email)
  assert.deepEqual([back.registered, back.deleted, back.firstName], [true, true, 'Hanna'])
  assert.equal(errorCode(await api.call('POST', '/auth/register', { proof: back.proof, name: 'Someone Else', pin: '258036' })), 'ACCOUNT_DELETED')

  const restored = await api.call('POST', '/auth/restore', { proof: back.proof, pin: '739125', device: 'New phone' })
  assert.equal(restored.status, 200, JSON.stringify(restored.data))
  assert.deepEqual([restored.data.user.id, restored.data.user.name, restored.data.user.language], [user.user.id, 'Hanna Girma', 'am'], 'the same account, data kept')
  assert.equal((await api.call('GET', '/me', undefined, restored.data.accessToken)).status, 200)
  await helpers.signIn(user.email, '739125', 'Test phone')
})

test('restore: only for a deleted account', async () => {
  const user = await helpers.register()
  const { proof } = await helpers.proveEmail(user.email)
  assert.equal(errorCode(await api.call('POST', '/auth/restore', { proof, pin: '739125' })), 'NOTHING_TO_RESTORE')
})

test('profile phone: optional, any Ethiopian mobile, one account per number, removable', async () => {
  const user = await helpers.register()
  assert.equal((await api.call('GET', '/me', undefined, user.accessToken)).data.phone, null, 'none at sign-up')
  const phone = newPhone()
  const set = await api.call('PATCH', '/me', { phone: `0${phone.slice(4)}` }, user.accessToken)
  assert.equal(set.status, 200, JSON.stringify(set.data))
  assert.equal(set.data.phone, phone, 'stored as +251…')
  assert.equal(errorCode(await api.call('PATCH', '/me', { phone: '0111223344' }, user.accessToken)), 'VALIDATION')

  const other = await helpers.register()
  const taken = await api.call('PATCH', '/me', { phone }, other.accessToken)
  assert.deepEqual([taken.status, errorCode(taken)], [409, 'PHONE_TAKEN'])

  assert.equal((await api.call('PATCH', '/me', { phone: null }, user.accessToken)).data.phone, null)
  assert.equal((await api.call('PATCH', '/me', { phone }, other.accessToken)).status, 200, 'free again')
})
