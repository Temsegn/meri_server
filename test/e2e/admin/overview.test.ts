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

test('overview: new, Amharic, suspended and Premium users are counted', async () => {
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
  assert.equal(second.push.live, false, 'no push service in tests')

  await admins.call('POST', `/admin/users/${b.user.id}/status`, { status: 'suspended', reason: 'Spam account' }, adminToken)
  const third = await overview()
  assert.deepEqual([diff((o) => o.users, second, third), diff((o) => o.suspended, second, third), diff((o) => o.audience.all, second, third)], [0, 1, -1])
})

test('report: totals, the change and the chart cover the period and end now', async () => {
  const before = (await get('/admin/report?period=1')).data
  const user = await helpers.register()
  await prisma.payment.create({ data: { userId: user.user.id, plan: 'SIX_MONTHS', amountSantim: 60_000, status: 'paid', settledAt: new Date() } })
  await prisma.payment.create({ data: { userId: user.user.id, plan: 'SIX_MONTHS', amountSantim: 70_000, status: 'failed', settledAt: new Date() } })
  const old = await helpers.register()
  await prisma.user.update({ where: { id: old.user.id }, data: { createdAt: new Date(Date.now() - 800 * 86_400_000) } })

  const today = (await get('/admin/report?period=1')).data
  assert.deepEqual([today.facts.users.total - before.facts.users.total, today.facts.premium.total - before.facts.premium.total], [1, 60_000], 'failed payments and older users are left out')
  for (const period of ['1', '7', '30', '91', '182', '364', 'all']) {
    const { facts, firstPoint, stepMs } = (await get(`/admin/report?period=${period}`)).data
    const end = Date.parse(firstPoint) + facts.users.points.length * stepMs
    assert.ok(end > Date.now() && end - Date.now() <= (period === '1' ? 3_600_000 : 86_400_000), `${period}: the last point is now`)
    assert.ok(facts.users.points.at(-1) >= 1, period)
    if (period !== 'all') assert.ok(facts.users.before !== null, `${period}: compared, there are users from long before`)
    if (['7', '30'].includes(period)) assert.equal(facts.users.points.reduce((sum: number, n: number) => sum + n, 0), facts.users.total, period)
  }
  const all = (await get('/admin/report?period=all')).data.facts.users
  assert.equal(all.total, await prisma.user.count({ where: { role: 'USER' } }))
  assert.equal(all.before, null)
  assert.equal(errorCode(await get('/admin/report?period=5')), 'VALIDATION')
})

test('activity: what admins changed, newest first, with names, by area, admin, user and page; looking is left out', async () => {
  const user = await helpers.register()
  await get(`/admin/users/${user.user.id}`)
  await admins.call('POST', `/admin/users/${user.user.id}/premium`, { months: 2, reason: 'Won the quiz' }, adminToken)
  await admins.call('POST', `/admin/users/${user.user.id}/status`, { status: 'suspended', reason: 'Spam account' }, adminToken)
  const about = (await get(`/admin/audit?userId=${user.user.id}`)).data
  assert.deepEqual(about.items.map((item: any) => [item.action, item.area, item.actorName, item.people]), [['users.suspend', 'users', 'Selam Admin', ['Abebe Kebede']], ['premium.grant', 'premium', 'Selam Admin', ['Abebe Kebede']]])
  assert.deepEqual(about.counts, { users: 1, premium: 1 })
  const byArea = (await get('/admin/audit?area=premium')).data.items
  assert.ok(byArea.length > 0 && byArea.every((item: any) => item.action.startsWith('premium.')))

  const { id: actorId } = await admins.createAdmin()
  await prisma.auditLog.createMany({ data: Array.from({ length: 60 }, () => ({ actorId, action: 'settings.update' })) })
  const page = (await get(`/admin/audit?actorId=${actorId}`)).data
  const next = (await get(`/admin/audit?actorId=${actorId}&cursor=${page.nextCursor}`)).data
  assert.deepEqual([page.items.length, next.items.length, next.nextCursor, page.counts.settings], [50, 10, null, 60])
  assert.equal(new Set([...page.items, ...next.items].map((item: any) => item.id)).size, 60, 'no item twice')
  assert.equal(errorCode(await get('/admin/audit?area=nothing')), 'VALIDATION')
})

test('user money: payments, rewards and withdrawals in one list, newest first', async () => {
  const { user } = await helpers.register()
  const at = (minutes: number) => new Date(Date.now() - minutes * 60_000)
  await prisma.payment.create({ data: { userId: user.id, plan: 'ONE_YEAR', amountSantim: 100_000, status: 'pending', createdAt: at(3) } })
  await prisma.platformEntry.create({ data: { userId: user.id, kind: 'invite_reward', amountSantim: -5_000, source: `invite:${user.id}`, createdAt: at(2) } })
  await prisma.withdrawal.create({ data: { userId: user.id, amountSantim: 20_000, bankCode: 855, bankName: 'telebirr', accountNumber: '0911004821', accountName: 'Abebe', status: 'review', createdAt: at(1) } })
  const { items } = (await get(`/admin/users/${user.id}/money`)).data
  assert.deepEqual(items.map((item: any) => [item.kind, item.text, item.status]), [['withdrawal', 'telebirr ending 4821', 'review'], ['invite_reward', null, 'paid'], ['premium_payment', '1 year', 'pending']])
  assert.ok(await prisma.auditLog.findFirst({ where: { actorId: adminId, action: 'users.money', targetId: user.id } }))
})

test('overview and audit are for super admins only', async () => {
  const user = await helpers.register()
  for (const path of ['/admin/overview', '/admin/report', '/admin/audit', `/admin/users/${user.user.id}/money`, `/admin/users/${user.user.id}/premium`]) {
    assert.equal((await get(path, user.accessToken)).status, 403, path)
    assert.equal((await get(path, '')).status, 401, path)
  }
})
