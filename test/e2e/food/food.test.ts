import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { PruneDeletedFoodJob } from '../../../src/modules/food/jobs/prune-deleted-food.job'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
})
after(() => api.app.close())

type Changes = { foods?: unknown[]; meals?: unknown[]; favorites?: unknown }
const push = (token: string, changes: Changes) => api.call('POST', '/food/changes', changes, token)
const pull = (token: string, since = 0) => api.call('GET', `/food/changes?since=${since}`, undefined, token)
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const food = (fields: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  deleted: false,
  updatedAt: minutesAgo(10),
  name: 'Grandma’s kitfo',
  description: 'Minced beef with mitmita',
  calories: 650,
  protein: 45,
  carbs: 5,
  fat: 48,
  prepMinutes: 20,
  slots: ['lunch', 'dinner'],
  ...fields,
})
const meal = (date: string, slot: string, minutes: number, fields: Record<string, unknown> = {}) => ({
  date,
  slot,
  deleted: false,
  updatedAt: minutesAgo(minutes),
  foodId: 'f-shiro',
  time: '12:30',
  eaten: false,
  reminder: true,
  ...fields,
})

async function twoPhones() {
  const first = await helpers.register(undefined, '258036', 'Phone A')
  const second = await helpers.signIn(first.email, first.pin, 'Phone B')
  return { userId: first.user.id, a: first.accessToken, b: second.accessToken }
}

test('food: own foods, the meal plan and favourites reach the other phone', async () => {
  const { a, b } = await twoPhones()
  assert.deepEqual((await pull(b)).data, { foods: [], meals: [], favorites: null, since: 0, more: false })

  const kitfo = food()
  const { description: _, calories: __, protein: ___, carbs: ____, fat: _____, prepMinutes: ______, ...tea } = food({ name: 'Spiced tea', slots: ['drink'] })
  const lunch = meal('2026-12-24', 'lunch', 5, { foodId: kitfo.id })
  const favorites = { updatedAt: minutesAgo(5), foodIds: ['f-shiro', kitfo.id] }
  assert.equal((await push(a, { foods: [kitfo, tea], meals: [lunch, meal('2026-12-24', 'breakfast', 5)], favorites })).status, 204)

  const page = (await pull(b)).data
  assert.deepEqual(page.foods, [kitfo, { ...tea, description: null, calories: null, protein: null, carbs: null, fat: null, prepMinutes: null }])
  assert.deepEqual(page.meals.map((m: { slot: string }) => m.slot).sort(), ['breakfast', 'lunch'])
  assert.deepEqual(page.meals.find((m: { slot: string }) => m.slot === 'lunch'), { ...lunch, updatedAt: page.meals[0].updatedAt })
  assert.deepEqual(page.favorites, { ...favorites, updatedAt: page.favorites.updatedAt })
})

test('food: one meal per slot and day, the newer plan wins; a cleared slot can be planned again', async () => {
  const { a, b } = await twoPhones()
  await push(a, { meals: [meal('2026-12-24', 'dinner', 9)] })
  await push(b, { meals: [meal('2026-12-24', 'dinner', 8, { foodId: 'f-tibs' })] })
  await push(a, { meals: [meal('2026-12-24', 'dinner', 9, { foodId: 'f-fish' })] })
  let [dinner] = (await pull(a)).data.meals
  assert.equal(dinner.foodId, 'f-tibs')

  await push(a, { meals: [{ date: '2026-12-24', slot: 'dinner', deleted: true, updatedAt: minutesAgo(7) }] })
  await push(b, { meals: [meal('2026-12-24', 'dinner', 6, { eaten: true })] })
  ;[dinner] = (await pull(a)).data.meals
  assert.deepEqual([dinner.deleted, dinner.eaten], [false, true])
})

test('food: another user’s foods and plans are never shown or changed', async () => {
  const owner = await twoPhones()
  const stranger = await helpers.register()
  const kitfo = food()
  await push(owner.a, { foods: [kitfo], meals: [meal('2026-12-24', 'lunch', 5)] })
  await push(stranger.accessToken, { foods: [{ id: kitfo.id, deleted: true, updatedAt: minutesAgo(1) }], meals: [meal('2026-12-24', 'lunch', 1, { foodId: 'f-fish' })] })
  const theirs = (await pull(stranger.accessToken)).data
  assert.deepEqual(theirs.foods, [])
  assert.equal(theirs.meals[0].foodId, 'f-fish', 'the same day and slot is a separate plan for each person')
  const mine = (await pull(owner.a)).data
  assert.equal(mine.foods[0].deleted, false)
  assert.equal(mine.meals[0].foodId, 'f-shiro')
})

test('food: old deletions are removed after 90 days; a phone away longer must download everything again', async () => {
  const { userId, a } = await twoPhones()
  const kitfo = food()
  await push(a, { foods: [kitfo] })
  const { since } = (await pull(a)).data
  await push(a, { foods: [{ id: kitfo.id, deleted: true, updatedAt: minutesAgo(1) }] })
  await prisma.food.update({ where: { id: kitfo.id }, data: { deletedAt: new Date(Date.now() - 91 * 86_400_000) } })
  await provider(api, 'modules/food/jobs/prune-deleted-food.job', PruneDeletedFoodJob).run()
  assert.equal(await prisma.food.count({ where: { userId } }), 0)
  assert.equal(errorCode(await pull(a, since)), 'RESYNC_REQUIRED')
})

test('food: every field is checked; signed in only', async () => {
  const { a } = await twoPhones()
  const bad: Changes[] = [
    { foods: [food({ slots: [] })] },
    { foods: [food({ slots: ['brunch'] })] },
    { foods: [food({ calories: -5 })] },
    { meals: [meal('2026-12-24', 'lunch', 1, { foodId: 'F SHIRO' })] },
    { meals: [meal('2026-12-24', 'lunch', 1), meal('2026-12-24', 'lunch', 2)] },
    { favorites: { updatedAt: minutesAgo(1), foodIds: ['f-shiro', 'f-shiro'] } },
  ]
  for (const body of bad) assert.equal(errorCode(await push(a, body)), 'VALIDATION', JSON.stringify(body).slice(0, 120))
  assert.equal(errorCode(await api.call('GET', '/food/changes')), 'UNAUTHENTICATED')
})
