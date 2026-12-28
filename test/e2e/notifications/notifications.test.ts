import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { PushService } from '../../../src/core/push/push.service'
import type { PushMessage, PushResult } from '../../../src/core/push/fcm'
import { NotificationsService } from '../../../src/modules/notifications/services/notifications.service'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'
import { waitFor } from '../../support/wait'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
let notifications: NotificationsService
/** Every push the app tried to send; a token listed in `gone` answers like an uninstalled app. */
const pushes: { token: string; message: PushMessage }[] = []
const gone = new Set<string>()
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
  notifications = provider(api, 'modules/notifications/services/notifications.service', NotificationsService)
  provider(api, 'core/push/push.service', PushService).deliver = async (token, message): Promise<PushResult> => {
    pushes.push({ token, message })
    return gone.has(token) ? 'token-gone' : 'sent'
  }
})
after(() => api.app.close())

const pushToken = () => `fcm-${randomUUID()}-${randomUUID()}`
const pushedTo = (token: string) => pushes.filter((push) => push.token === token)
const register = async (accessToken: string) => {
  const token = pushToken()
  assert.equal((await api.call('PUT', '/notifications/device', { token, platform: 'android' }, accessToken)).status, 204)
  return token
}
const notify = (userId: string, title: string) => notifications.notify(prisma, userId, { type: 'message', title, body: 'Hello from Meri' })

test('device: registered for this sign-in; a phone that changes hands moves its token to the new account', async () => {
  const first = await helpers.register()
  const token = pushToken()
  assert.equal(errorCode(await api.call('PUT', '/notifications/device', { token, platform: 'android' })), 'UNAUTHENTICATED')
  assert.equal(errorCode(await api.call('PUT', '/notifications/device', { token, platform: 'windows' }, first.accessToken)), 'VALIDATION')
  assert.equal((await api.call('PUT', '/notifications/device', { token, platform: 'android' }, first.accessToken)).status, 204)
  assert.equal((await api.call('PUT', '/notifications/device', { token, platform: 'android' }, first.accessToken)).status, 204, 'repeating is harmless')
  assert.equal((await prisma.deviceToken.findUnique({ where: { token } }))?.userId, first.user.id)

  const second = await helpers.register()
  assert.equal((await api.call('PUT', '/notifications/device', { token, platform: 'android' }, second.accessToken)).status, 204)
  assert.equal((await prisma.deviceToken.findUnique({ where: { token } }))?.userId, second.user.id)
  assert.equal(await prisma.deviceToken.count({ where: { userId: first.user.id } }), 0, 'the old account no longer gets this phone’s pushes')

  const newer = pushToken()
  await api.call('PUT', '/notifications/device', { token: newer, platform: 'android' }, second.accessToken)
  assert.deepEqual((await prisma.deviceToken.findMany({ where: { userId: second.user.id } })).map((row) => row.token), [newer], 'one token per sign-in')
})

test('list: newest first with the unread count; mark one or all read; only your own', async () => {
  const user = await helpers.register()
  const other = await helpers.register()
  for (const title of ['First', 'Second', 'Third']) await notify(user.user.id, title)
  const theirs = await notify(other.user.id, 'Not yours')
  const list = () => api.call('GET', '/notifications', undefined, user.accessToken).then((res) => res.data)

  const page = await list()
  assert.deepEqual(page.items.map((item: { title: string }) => item.title), ['Third', 'Second', 'First'])
  assert.deepEqual(Object.keys(page.items[0]).sort(), ['body', 'createdAt', 'id', 'readAt', 'title', 'type'])
  assert.deepEqual([page.unreadCount, page.nextCursor], [3, null])

  assert.equal((await api.call('POST', `/notifications/${page.items[0].id}/read`, undefined, user.accessToken)).status, 204)
  assert.equal((await api.call('POST', `/notifications/${page.items[0].id}/read`, undefined, user.accessToken)).status, 204, 'again is fine')
  const afterOne = await list()
  assert.equal(afterOne.unreadCount, 2)
  assert.ok(afterOne.items[0].readAt)
  assert.equal(errorCode(await api.call('POST', `/notifications/${theirs.id}/read`, undefined, user.accessToken)), 'NOTIFICATION_NOT_FOUND')

  assert.equal((await api.call('POST', '/notifications/read-all', undefined, user.accessToken)).status, 204)
  assert.equal((await list()).unreadCount, 0)
  assert.equal((await api.call('GET', '/notifications', undefined, other.accessToken)).data.unreadCount, 1, 'the other user is untouched')
})

test('list: 30 a page, then the next page by cursor', async () => {
  const user = await helpers.register()
  for (let i = 1; i <= 32; i++) await notify(user.user.id, `Message ${i}`)
  const first = (await api.call('GET', '/notifications', undefined, user.accessToken)).data
  assert.equal(first.items.length, 30)
  assert.equal(first.items[0].title, 'Message 32')
  const second = (await api.call('GET', `/notifications?cursor=${first.nextCursor}`, undefined, user.accessToken)).data
  assert.deepEqual(second.items.map((item: { title: string }) => item.title), ['Message 2', 'Message 1'])
  assert.equal(second.nextCursor, null)
})

test('settings: all on at first; change some; security alerts can’t be turned off', async () => {
  const user = await helpers.register()
  const settings = (body?: object) => api.call(body ? 'PATCH' : 'GET', '/notifications/settings', body, user.accessToken)
  assert.deepEqual((await settings()).data, { message: true, payment: true, withdrawal: true, reward: true })
  assert.deepEqual((await settings({ message: false, reward: false })).data, { message: false, payment: true, withdrawal: true, reward: false })
  assert.deepEqual((await settings({ reward: true })).data, { message: false, payment: true, withdrawal: true, reward: true }, 'only what was sent changes')
  for (const body of [{ security: false }, {}, { message: 'no' }]) assert.equal(errorCode(await settings(body)), 'VALIDATION')
  assert.equal(errorCode(await api.call('GET', '/notifications/settings')), 'UNAUTHENTICATED')
})

test('push: a new sign-in alerts the other devices, not the one that signed in; a turned-off kind stays in the list only', async () => {
  const first = await helpers.register(undefined, '258036', 'Tecno Spark')
  const firstToken = await register(first.accessToken)
  const second = await helpers.signIn(first.email, first.pin, 'Samsung A15')
  const secondToken = await register(second.accessToken)

  await waitFor(async () => pushedTo(firstToken).length === 1)
  assert.equal(pushedTo(firstToken)[0].message.title, 'New sign-in')
  assert.match(pushedTo(firstToken)[0].message.body, /Samsung A15/)
  assert.equal(pushedTo(firstToken)[0].message.data?.type, 'security')

  await api.call('PATCH', '/notifications/settings', { message: false }, first.accessToken)
  await notify(first.user.id, 'Muted kind')
  await prisma.$transaction((tx) => notifications.notify(tx, first.user.id, { type: 'payment', title: 'Paid', body: 'Your payment went through.' }))
  await waitFor(async () => pushedTo(secondToken).some((push) => push.message.title === 'Paid'))
  assert.ok(!pushes.some((push) => push.message.title === 'Muted kind'), 'turned off: no push')
  assert.ok(!pushedTo(secondToken).some((push) => push.message.title === 'New sign-in'), 'the new device isn’t told about itself')
  const titles = (await api.call('GET', '/notifications', undefined, first.accessToken)).data.items.map((item: { title: string }) => item.title)
  assert.deepEqual(titles.slice(0, 3), ['Paid', 'Muted kind', 'New sign-in'], 'every item is in the list')
})

test('push: a signed-out device or an uninstalled app is forgotten, not pushed to', async () => {
  const user = await helpers.register()
  const signedOutToken = await register(user.accessToken)
  const other = await helpers.signIn(user.email, user.pin, 'Second phone')
  const goneToken = await register(other.accessToken)
  gone.add(goneToken)
  assert.equal((await api.call('POST', '/auth/sign-out', undefined, user.accessToken)).status, 204)

  await notify(user.user.id, 'Anyone there?')
  await waitFor(async () => (await prisma.deviceToken.count({ where: { userId: user.user.id } })) === 0)
  assert.equal(pushedTo(signedOutToken).filter((push) => push.message.title === 'Anyone there?').length, 0, 'signed out: never sent')
  assert.equal(pushedTo(goneToken).filter((push) => push.message.title === 'Anyone there?').length, 1, 'tried once, then forgotten')
})
