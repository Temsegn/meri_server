import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { adminHelpers } from '../../support/admin'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'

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

const get = (path: string, token = adminToken) => admins.call('GET', path, undefined, token)
const overview = async () => (await get('/admin/overview')).data

test('overview: new, Amharic, suspended and Premium users are counted; sign-ups by day end today', async () => {
  const first = await overview()
  const [a, b] = [await helpers.register(), await helpers.register()]
  await prisma.user.update({ where: { id: a.user.id }, data: { language: 'am' } })
  await admins.call('POST', `/admin/users/${a.user.id}/premium`, { months: 1, reason: 'A gift' }, adminToken)
  const second = await overview()
  const diff = (pick: (o: any) => number, from: any, to: any) => pick(to) - pick(from)
  assert.deepEqual(
    [diff((o) => o.users, first, second), diff((o) => o.audience.all, first, second), diff((o) => o.audience.am, first, second), diff((o) => o.premium, first, second)],
    [2, 2, 1, 1],
  )
  assert.equal(second.signUps.length, 30)
  assert.equal(second.signUps.at(-1).day, new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10), 'today in Addis Ababa')
  assert.equal(diff((o) => o.signUps.at(-1).count, first, second), 2)
  assert.equal(second.push.live, false, 'no push service in tests')

  await admins.call('POST', `/admin/users/${b.user.id}/status`, { status: 'suspended', reason: 'Spam account' }, adminToken)
  const third = await overview()
  assert.deepEqual([diff((o) => o.users, second, third), diff((o) => o.suspended, second, third), diff((o) => o.audience.all, second, third)], [0, 1, -1])
})

test('audit: what admins did, newest first, with names, by kind and by page', async () => {
  const user = await helpers.register()
  await get(`/admin/users/${user.user.id}`)
  const premium = await get(`/admin/users/${user.user.id}/premium`)
  assert.deepEqual([premium.data.premium, premium.data.premiumUntil], [false, null])
  const { items } = (await get('/admin/audit')).data
  const mine = items.filter((item: any) => item.targetId === user.user.id)
  assert.deepEqual(mine.map((item: any) => [item.action, item.actorId, item.actorName]), [['premium.view', adminId, 'Selam Admin'], ['users.view', adminId, 'Selam Admin']])
  const users = (await get('/admin/audit?action=users')).data.items
  assert.ok(users.length > 0 && users.every((item: any) => item.action.startsWith('users.')))

  await prisma.auditLog.createMany({ data: Array.from({ length: 60 }, () => ({ actorId: adminId, action: 'test.page' })) })
  const page = (await get('/admin/audit?action=test')).data
  const next = (await get(`/admin/audit?action=test&cursor=${page.nextCursor}`)).data
  assert.equal(page.items.length, 50)
  assert.equal(new Set([...page.items, ...next.items].map((item: any) => item.id)).size, 50 + next.items.length, 'no item twice')
  assert.equal(errorCode(await get('/admin/audit?action=Bad%25')), 'VALIDATION')
})

test('overview and audit are for super admins only', async () => {
  const user = await helpers.register()
  for (const path of ['/admin/overview', '/admin/audit', `/admin/users/${user.user.id}/premium`]) {
    assert.equal((await get(path, user.accessToken)).status, 403, path)
    assert.equal((await get(path, '')).status, 401, path)
  }
})
