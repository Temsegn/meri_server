import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { adminHelpers } from '../../support/admin'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'
import { waitFor } from '../../support/wait'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
let admins: ReturnType<typeof adminHelpers>
let adminId: string
let adminToken: string
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
  admins = adminHelpers(api, prisma, helpers)
  const admin = await admins.createAdmin()
  adminId = admin.id
  adminToken = (await admins.adminSignIn(admin.email)).accessToken
})
after(() => api.app.close())

const send = (token: string, body: object) => api.call('POST', '/feedback', body, token)
const admin = (method: string, path = '', body?: unknown) => admins.call(method, `/admin/feedback${path}`, body, adminToken)
const find = async (query: string, id: string) => (await admin('GET', query)).data.items.find((item: { id: string }) => item.id === id)

test('feedback: a user writes, an admin answers inside Meri and it is done; it can be opened again', async () => {
  const user = await helpers.register()
  const sent = await send(user.accessToken, { kind: 'problem', text: 'The food reminder came late.' })
  assert.equal(sent.status, 201, JSON.stringify(sent.data))
  const { id } = sent.data
  const before = (await admin('GET')).data.counts
  const item = await find('?status=new&kind=problem', id)
  assert.deepEqual([item.userName, item.kind, item.done, item.reply], ['Abebe Kebede', 'problem', false, null])
  assert.equal(await find('?kind=idea', id), undefined)

  assert.equal(errorCode(await admin('POST', `/${id}/reply`, { message: ' ' })), 'VALIDATION')
  assert.equal((await admin('POST', `/${id}/reply`, { message: 'Fixed today. Thank you!' })).status, 204)
  const answered = await find('?status=done', id)
  assert.deepEqual([answered.done, answered.reply], [true, 'Fixed today. Thank you!'])
  const counts = (await admin('GET')).data.counts
  assert.deepEqual([counts.new - before.new, counts.done - before.done, counts.all - before.all], [-1, 1, 0])
  const messages = async () => (await api.call('GET', '/notifications', undefined, user.accessToken)).data.items
  await waitFor(async () => (await messages()).some((one: { body: string }) => one.body === 'Fixed today. Thank you!'))

  assert.equal((await admin('POST', `/${id}/status`, { done: false })).status, 204)
  assert.equal((await find('?status=new', id)).reply, 'Fixed today. Thank you!')
  assert.equal((await admin('POST', `/${id}/status`, { done: true })).status, 204)
  const log = await prisma.auditLog.findMany({ where: { actorId: adminId, targetId: user.user.id }, orderBy: { createdAt: 'asc' } })
  assert.deepEqual(log.map((row) => row.action), ['feedback.reply', 'feedback.reopen', 'feedback.done'])
  assert.equal(errorCode(await admin('POST', `/${randomUUID()}/status`, { done: true })), 'NOT_FOUND')
})

test('feedback: 10 a day; checked; only super admins read it', async () => {
  const user = await helpers.register()
  for (const body of [{ kind: 'problem', text: 'a' }, { kind: 'angry', text: 'Hello there' }, { kind: 'idea', text: 'x'.repeat(2_001) }]) assert.equal(errorCode(await send(user.accessToken, body)), 'VALIDATION')
  const answers = await Promise.all(Array.from({ length: 11 }, () => send(user.accessToken, { kind: 'thanks', text: 'Thank you' })))
  assert.deepEqual(answers.map((answer) => answer.status).sort(), [...Array(10).fill(201), 429])
  assert.equal(errorCode(await api.call('GET', '/admin/feedback', undefined, user.accessToken)), 'FORBIDDEN')
  assert.equal(errorCode(await api.call('POST', '/feedback', { kind: 'idea', text: 'Hello there' })), 'UNAUTHENTICATED')
})
