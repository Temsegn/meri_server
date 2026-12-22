import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'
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
  const elsewhere = await helpers.signIn(user.phone, '2580', 'Other phone')
  await api.call('PATCH', '/me', { name: 'Hanna Girma', language: 'am' }, user.accessToken)

  assert.equal(errorCode(await api.call('POST', '/me/delete', { confirmToken: 'x'.repeat(40) }, user.accessToken)), 'CONFIRM_AGAIN')
  const { confirmToken } = (await api.call('POST', '/auth/confirm', { pin: '2580' }, user.accessToken)).data
  assert.equal((await api.call('POST', '/me/delete', { confirmToken }, user.accessToken)).status, 204)

  assert.equal(errorCode(await api.call('GET', '/me', undefined, user.accessToken)), 'UNAUTHENTICATED', 'refused at once')
  assert.equal(errorCode(await api.call('GET', '/me', undefined, elsewhere.accessToken)), 'UNAUTHENTICATED', 'on every device')
  await waitFor(async () => (await api.call('POST', '/auth/refresh', { refreshToken: elsewhere.refreshToken })).status === 401)

  const back = await helpers.proveNumber(user.phone)
  assert.deepEqual([back.registered, (back as { deleted?: boolean }).deleted, back.firstName], [true, true, 'Hanna'])
  assert.equal(errorCode(await api.call('POST', '/auth/sign-in', { proof: back.proof, pin: '2580' })), 'ACCOUNT_DELETED')
  assert.equal(errorCode(await api.call('POST', '/auth/register', { proof: back.proof, name: 'Someone Else', pin: '2580' })), 'ACCOUNT_DELETED')

  const restored = await api.call('POST', '/auth/restore', { proof: back.proof, pin: '7391', device: 'New phone' })
  assert.equal(restored.status, 200, JSON.stringify(restored.data))
  assert.deepEqual([restored.data.user.id, restored.data.user.name, restored.data.user.language], [user.user.id, 'Hanna Girma', 'am'], 'the same account, data kept')
  assert.equal((await api.call('GET', '/me', undefined, restored.data.accessToken)).status, 200)
  await helpers.signIn(user.phone, '7391', 'Test phone')
})

test('restore: only for a deleted account', async () => {
  const user = await helpers.register()
  const { proof } = await helpers.proveNumber(user.phone)
  assert.equal(errorCode(await api.call('POST', '/auth/restore', { proof, pin: '7391' })), 'NOTHING_TO_RESTORE')
})
