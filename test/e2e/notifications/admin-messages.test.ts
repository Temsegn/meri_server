import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import type { PushMessage } from '../../../src/core/push/fcm'
import { PushService } from '../../../src/core/push/push.service'
import { JobQueue } from '../../../src/core/queue/job-queue.service'
import { adminHelpers } from '../../support/admin'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'
import { waitFor } from '../../support/wait'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
let admins: ReturnType<typeof adminHelpers>
const pushes: { token: string; message: PushMessage }[] = []
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
  admins = adminHelpers(api, prisma, helpers)
  provider(api, 'core/push/push.service', PushService).deliver = async (token, message) => {
    pushes.push({ token, message })
    return 'sent'
  }
})
after(() => api.app.close())

/** An Amharic-language app user with a device; the message tests send to Amharic users only, to stay small. */
async function amharicUser() {
  const user = await helpers.register()
  assert.equal((await api.call('PATCH', '/me', { language: 'am' }, user.accessToken)).status, 200)
  const token = `fcm-${randomUUID()}-${randomUUID()}`
  await api.call('PUT', '/notifications/device', { token, platform: 'android' }, user.accessToken)
  return { ...user, token }
}
const titlesOf = async (accessToken: string) =>
  (await api.call('GET', '/notifications', undefined, accessToken)).data.items.map((item: { title: string }) => item.title)

test('messages: a super admin sends to one language; each user gets it in the list and by push, unless pushes are off', async () => {
  const admin = await admins.createAdmin()
  const { accessToken } = await admins.adminSignIn(admin.email)
  const reader = await amharicUser()
  const quiet = await amharicUser()
  await api.call('PATCH', '/notifications/settings', { message: false }, quiet.accessToken)
  const english = await helpers.register()
  const title = `Holiday hours ${randomUUID().slice(0, 8)}`

  const sent = await admins.call('POST', '/admin/messages', { title, body: 'Support is closed on Friday.', language: 'am' }, accessToken)
  assert.equal(sent.status, 202, JSON.stringify(sent.data))
  assert.deepEqual(Object.keys(sent.data).sort(), ['body', 'createdAt', 'finishedAt', 'id', 'kind', 'language', 'recipients', 'senderId', 'title', 'userIds'])
  assert.equal(sent.data.senderId, admin.id)

  await waitFor(async () => Boolean((await prisma.broadcast.findUniqueOrThrow({ where: { id: sent.data.id } })).finishedAt))
  assert.ok((await titlesOf(reader.accessToken)).includes(title))
  assert.ok((await titlesOf(quiet.accessToken)).includes(title), 'pushes off: still in the list')
  assert.ok(!(await titlesOf(english.accessToken)).includes(title), 'another language: not sent')
  await waitFor(async () => pushes.some((push) => push.token === reader.token && push.message.title === title))
  assert.ok(!pushes.some((push) => push.token === quiet.token && push.message.title === title), 'pushes off: no push')

  const audit = await prisma.auditLog.findFirst({ where: { targetId: sent.data.id } })
  assert.deepEqual([audit?.actorId, audit?.action, audit?.detail], [admin.id, 'messages.send', { title, kind: 'phone', language: 'am' }])

  const list = await admins.call('GET', '/admin/messages', undefined, accessToken)
  const mine = list.data.items.find((item: { id: string }) => item.id === sent.data.id)
  assert.ok(mine.finishedAt)
  assert.ok(mine.recipients >= 2)
  assert.deepEqual([mine.senderName, mine.people, mine.kind], ['Selam Admin', null, 'phone'])
  assert.ok(list.data.total >= 1 && list.data.deliveries >= 2)
})

test('messages: chosen people only, once each; one shown in the app is never pushed, a full screen one is', async () => {
  const admin = await admins.createAdmin()
  const { accessToken } = await admins.adminSignIn(admin.email)
  const [chosen, suspended, other] = [await amharicUser(), await amharicUser(), await amharicUser()]
  await prisma.user.update({ where: { id: suspended.user.id }, data: { suspendedAt: new Date() } })
  const send = async (kind: string) => {
    const title = `For you ${randomUUID().slice(0, 8)}`
    const { data, status } = await admins.call('POST', '/admin/messages', { title, body: 'Hello', kind, userIds: [chosen.user.id, chosen.user.id, suspended.user.id] }, accessToken)
    assert.equal(status, 202, JSON.stringify(data))
    await waitFor(async () => Boolean((await prisma.broadcast.findUniqueOrThrow({ where: { id: data.id } })).finishedAt))
    return title
  }
  const quiet = await send('app')
  const loud = await send('full')
  await waitFor(async () => pushes.some((push) => push.message.title === loud))
  assert.deepEqual(pushes.filter((push) => [quiet, loud].includes(push.message.title)).map((push) => [push.token, push.message.title]), [[chosen.token, loud]])
  const { items } = (await api.call('GET', '/notifications', undefined, chosen.accessToken)).data
  assert.deepEqual(items.filter((item: any) => [quiet, loud].includes(item.title)).map((item: any) => item.kind), ['full', 'app'])
  assert.ok(!(await titlesOf(other.accessToken)).includes(quiet))
  const listed = (await admins.call('GET', '/admin/messages', undefined, accessToken)).data.items.find((item: any) => item.title === quiet)
  assert.deepEqual([listed.recipients, listed.people.length], [1, 3], 'a suspended user gets nothing')
  const activity = (await admins.call('GET', `/admin/audit?actorId=${admin.id}`, undefined, accessToken)).data.items
  assert.ok(activity[0].people.includes('Abebe Kebede'))
})

test('messages: running a finished broadcast again sends nothing twice', async () => {
  const admin = await admins.createAdmin()
  const { accessToken } = await admins.adminSignIn(admin.email)
  const user = await amharicUser()
  const title = `Once only ${randomUUID().slice(0, 8)}`
  const sent = await admins.call('POST', '/admin/messages', { title, body: 'Just once.', language: 'am' }, accessToken)
  await waitFor(async () => Boolean((await prisma.broadcast.findUniqueOrThrow({ where: { id: sent.data.id } })).finishedAt))
  const recipients = (await prisma.broadcast.findUniqueOrThrow({ where: { id: sent.data.id } })).recipients

  await provider(api, 'core/queue/job-queue.service', JobQueue).add('notifications.broadcast', { broadcastId: sent.data.id })
  await waitFor(async () => (await prisma.job.count({ where: { type: 'notifications.broadcast', payload: { equals: { broadcastId: sent.data.id } } } })) === 0)
  assert.equal((await titlesOf(user.accessToken)).filter((item: string) => item === title).length, 1)
  assert.equal((await prisma.broadcast.findUniqueOrThrow({ where: { id: sent.data.id } })).recipients, recipients)
})

test('messages: super admins only; title and body are checked', async () => {
  const user = await helpers.register()
  assert.equal(errorCode(await api.call('POST', '/admin/messages', { title: 'Hi', body: 'There' }, user.accessToken)), 'FORBIDDEN')
  assert.equal(errorCode(await api.call('GET', '/admin/messages', undefined, user.accessToken)), 'FORBIDDEN')
  const admin = await admins.createAdmin()
  const { accessToken } = await admins.adminSignIn(admin.email)
  for (const body of [{ title: ' ', body: 'Text' }, { title: 'Hi', body: 'x'.repeat(501) }, { title: 'Hi', body: 'Text', language: 'fr' }, { title: 'Hi', body: 'Text', userIds: [] }, { title: 'Hi', body: 'Text', kind: 'loud' }, { title: 'Hi', body: 'Text', language: 'am', userIds: [randomUUID()] }]) {
    assert.equal(errorCode(await admins.call('POST', '/admin/messages', body, accessToken)), 'VALIDATION')
  }
})
