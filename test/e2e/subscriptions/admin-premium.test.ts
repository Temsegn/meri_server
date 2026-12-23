import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { PremiumNoticesJob } from '../../../src/modules/subscriptions/jobs/premium-notices.job'
import { SubscriptionsService } from '../../../src/modules/subscriptions/services/subscriptions.service'
import { adminHelpers } from '../../support/admin'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'
import { waitFor } from '../../support/wait'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
let admins: ReturnType<typeof adminHelpers>
let adminToken: string
let adminId: string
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

const grant = (userId: string, body: object, token = adminToken) => admins.call('POST', `/admin/users/${userId}/premium`, body, token)
const end = (userId: string, body: object, token = adminToken) => admins.call('POST', `/admin/users/${userId}/premium/end`, body, token)
const status = (token: string) => api.call('GET', '/subscriptions/me', undefined, token).then((res) => res.data)
const pay = (userId: string) =>
  prisma.$transaction((tx) => provider(api, 'modules/subscriptions/services/subscriptions.service', SubscriptionsService).addPeriod(tx, userId, { plan: 'SIX_MONTHS' }, `payment:${randomUUID()}`))
const titles = async (userId: string) => (await prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } })).map((item) => item.title)

test('grant: months after any Premium the user has, audited with the reason', async () => {
  const user = await helpers.register()
  const paid = await pay(user.user.id)
  const res = await grant(user.user.id, { months: 2, reason: 'Payment failed twice at Chapa' })
  assert.equal(res.status, 201, JSON.stringify(res.data))
  assert.equal(res.data.plan, null)
  assert.equal(res.data.startsAt, paid.endsAt.toISOString(), 'added after the paid time')

  const now = await status(user.accessToken)
  assert.equal(now.premiumUntil, res.data.endsAt)
  const audit = await prisma.auditLog.findFirstOrThrow({ where: { targetId: user.user.id, action: 'premium.grant' } })
  assert.deepEqual([audit.actorId, audit.detail], [adminId, { months: 2, reason: 'Payment failed twice at Chapa' }])
})

test('grant: app users only; checked input; super admins only', async () => {
  const user = await helpers.register()
  assert.equal(errorCode(await grant(adminId, { months: 1, reason: 'Testing it' })), 'USER_NOT_FOUND', 'not for super admins')
  assert.equal(errorCode(await grant(randomUUID(), { months: 1, reason: 'Testing it' })), 'USER_NOT_FOUND')
  for (const body of [{ months: 13, reason: 'Too long' }, { months: 1, reason: 'no' }, { months: 1 }]) {
    assert.equal(errorCode(await grant(user.user.id, body)), 'VALIDATION', JSON.stringify(body))
  }
  assert.equal(errorCode(await grant(user.user.id, { months: 1, reason: 'Gift to myself' }, user.accessToken)), 'FORBIDDEN')
  assert.equal(errorCode(await end(user.user.id, { reason: 'Not allowed' }, user.accessToken)), 'FORBIDDEN')
})

test('end: Premium stops now, waiting time included; the history stays; a new payment starts from now', async () => {
  const user = await helpers.register()
  await pay(user.user.id)
  await pay(user.user.id)
  assert.equal((await end(user.user.id, { reason: 'Refunded by Chapa' })).status, 204)

  const after = await status(user.accessToken)
  assert.deepEqual([after.premium, after.premiumUntil, after.periods.length], [false, null, 2])
  assert.equal(errorCode(await end(user.user.id, { reason: 'Refunded by Chapa' })), 'NOT_PREMIUM')
  const audit = await prisma.auditLog.findFirstOrThrow({ where: { targetId: user.user.id, action: 'premium.end' } })
  assert.deepEqual(audit.detail, { reason: 'Refunded by Chapa' })

  const renewed = await pay(user.user.id)
  assert.ok(renewed.startsAt.getTime() <= Date.now() && renewed.startsAt.getTime() > Date.now() - 60_000)
  assert.equal((await status(user.accessToken)).premium, true)
})

test('notices: told once before Premium ends and once when it ends; renewing starts a new run', async () => {
  const user = await helpers.register()
  await pay(user.user.id)
  const job = provider(api, 'modules/subscriptions/jobs/premium-notices.job', PremiumNoticesJob)
  await prisma.premiumPeriod.updateMany({ where: { userId: user.user.id }, data: { endsAt: new Date(Date.now() + 2 * 86_400_000 - 60_000) } })

  await job.run()
  await job.run()
  await waitFor(async () => (await titles(user.user.id)).includes('Premium ends soon'))
  const ending = await prisma.notification.findFirstOrThrow({ where: { userId: user.user.id, title: 'Premium ends soon' } })
  assert.equal(ending.type, 'payment')
  assert.match(ending.body, /ends in 2 days/)

  await prisma.premiumPeriod.updateMany({ where: { userId: user.user.id }, data: { endsAt: new Date(Date.now() - 60_000) } })
  await job.run()
  await job.run()
  await waitFor(async () => (await titles(user.user.id)).includes('Premium ended'))
  await new Promise((resolve) => setTimeout(resolve, 300))
  const premiumTitles = (await titles(user.user.id)).filter((title) => title.startsWith('Premium'))
  assert.deepEqual(premiumTitles, ['Premium ends soon', 'Premium ended'], 'each told once, though the job ran twice')

  await pay(user.user.id)
  await job.run()
  assert.equal((await titles(user.user.id)).filter((title) => title === 'Premium ends soon').length, 1, 'a fresh 6 months isn’t ending soon')
})
