import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import type { PremiumPlan } from '@prisma/client'
import { addMonths } from '../../../src/common/time/day'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { SubscriptionsService } from '../../../src/modules/subscriptions/services/subscriptions.service'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
let subscriptions: SubscriptionsService
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
  subscriptions = provider(api, 'modules/subscriptions/services/subscriptions.service', SubscriptionsService)
})
after(() => api.app.close())

const add = (userId: string, plan: PremiumPlan, source = `payment:${randomUUID()}`) =>
  prisma.$transaction((tx) => subscriptions.addPeriod(tx, userId, { plan }, source))
const status = (token: string) => api.call('GET', '/subscriptions/me', undefined, token).then((res) => res.data)

test('plans: the two plans and their prices, without signing in', async () => {
  const res = await api.call('GET', '/subscriptions/plans')
  assert.equal(res.status, 200)
  assert.deepEqual(res.data, {
    items: [
      { id: 'SIX_MONTHS', months: 6, priceEtb: 380 },
      { id: 'ONE_YEAR', months: 12, priceEtb: 600 },
    ],
  })
})

test('status: free at first; a plan starts now; paying early adds time after the current end', async () => {
  const user = await helpers.register()
  assert.deepEqual(await status(user.accessToken), { premium: false, premiumUntil: null, periods: [] })

  const before = Date.now()
  const first = await add(user.user.id, 'SIX_MONTHS')
  assert.ok(first.startsAt.getTime() >= before - 1_000 && first.startsAt.getTime() <= Date.now())
  assert.equal(first.endsAt.toISOString(), addMonths(first.startsAt, 6).toISOString())

  const second = await add(user.user.id, 'ONE_YEAR')
  assert.equal(second.startsAt.toISOString(), first.endsAt.toISOString(), 'no paid day is lost')
  assert.equal(second.endsAt.toISOString(), addMonths(first.endsAt, 12).toISOString())

  const now = await status(user.accessToken)
  assert.equal(now.premium, true)
  assert.equal(now.premiumUntil, second.endsAt.toISOString())
  assert.deepEqual(now.periods.map((period: { plan: string }) => period.plan), ['ONE_YEAR', 'SIX_MONTHS'], 'newest first')
  assert.deepEqual(Object.keys(now.periods[0]).sort(), ['endsAt', 'plan', 'startsAt'])
})

test('status: the same payment reported twice adds time once, even at the same moment', async () => {
  const user = await helpers.register()
  const source = `payment:${randomUUID()}`
  const [a, b] = await Promise.all([add(user.user.id, 'SIX_MONTHS', source), add(user.user.id, 'SIX_MONTHS', source)])
  assert.deepEqual(a, b)
  assert.equal(await prisma.premiumPeriod.count({ where: { userId: user.user.id } }), 1)
})

test('status: two different payments at the same moment follow each other, never overlap', async () => {
  const user = await helpers.register()
  await Promise.all([add(user.user.id, 'SIX_MONTHS'), add(user.user.id, 'SIX_MONTHS')])
  const [later, earlier] = (await status(user.accessToken)).periods
  assert.equal(later.startsAt, earlier.endsAt)
})

test('status: Premium ends when its time is up; a new plan then starts from now', async () => {
  const user = await helpers.register()
  const old = await add(user.user.id, 'SIX_MONTHS')
  await prisma.premiumPeriod.updateMany({ where: { userId: user.user.id }, data: { startsAt: new Date('2025-01-01'), endsAt: new Date('2025-07-01') } })
  const expired = await status(user.accessToken)
  assert.deepEqual([expired.premium, expired.premiumUntil, expired.periods.length], [false, null, 1])

  const fresh = await add(user.user.id, 'ONE_YEAR')
  assert.ok(fresh.startsAt > old.startsAt && fresh.startsAt.getTime() <= Date.now(), 'starts now, not at the old end')
  assert.equal((await status(user.accessToken)).premium, true)
})

test('status: signed in only, and only your own', async () => {
  assert.equal(errorCode(await api.call('GET', '/subscriptions/me')), 'UNAUTHENTICATED')
  const payer = await helpers.register()
  const other = await helpers.register()
  await add(payer.user.id, 'ONE_YEAR')
  assert.equal((await status(other.accessToken)).premium, false)
})
