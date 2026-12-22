import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { NotificationsService } from '../../../src/modules/notifications/services/notifications.service'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
let notifications: NotificationsService
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
  notifications = provider(api, 'modules/notifications/services/notifications.service', NotificationsService)
})
after(() => api.app.close())

const pushToken = () => `fcm-${randomUUID()}-${randomUUID()}`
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
