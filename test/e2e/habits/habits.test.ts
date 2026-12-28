import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { PruneDeletedJob } from '../../../src/modules/habits/jobs/prune-deleted.job'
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

type Changes = { habits?: unknown[]; logs?: unknown[]; challenges?: unknown[] }
const push = (token: string, changes: Changes) => api.call('POST', '/habits/changes', changes, token)
const pull = (token: string, since = 0) => api.call('GET', `/habits/changes?since=${since}`, undefined, token)
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const habit = (fields: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  deleted: false,
  updatedAt: minutesAgo(10),
  name: 'Drink water',
  kind: 'good',
  category: 'Health',
  icon: 'water',
  days: [1, 2, 3, 4, 5],
  targetType: 'quantity',
  target: 8,
  unit: 'glasses',
  reminder: '07:30',
  startDate: '2026-12-01',
  ...fields,
})

/** One user on two phones. */
async function twoPhones() {
  const first = await helpers.register(undefined, '258036', 'Phone A')
  const second = await helpers.signIn(first.email, first.pin, 'Phone B')
  return { userId: first.user.id, a: first.accessToken, b: second.accessToken }
}

test('sync: what one phone pushes, the other pulls; the cursor then shows nothing new', async () => {
  const { a, b } = await twoPhones()
  assert.deepEqual((await pull(b)).data, { habits: [], logs: [], challenges: [], since: 0, more: false })

  const water = habit()
  const challenge = { id: randomUUID(), deleted: false, updatedAt: minutesAgo(5), title: '30 days of water', duration: 30, startDate: '2026-12-01', habitId: water.id, completedDates: ['2026-12-01'] }
  const pushed = await push(a, { habits: [water], logs: [{ habitId: water.id, date: '2026-12-01', deleted: false, updatedAt: minutesAgo(5), value: 6 }], challenges: [challenge] })
  assert.equal(pushed.status, 204, JSON.stringify(pushed.data))

  const page = (await pull(b)).data
  assert.deepEqual(page.habits, [{ ...water, description: null }])
  assert.deepEqual(page.logs, [{ habitId: water.id, date: '2026-12-01', value: 6, updatedAt: page.logs[0].updatedAt, deleted: false }])
  assert.deepEqual(page.challenges, [challenge])
  assert.equal(page.more, false)
  assert.ok(page.since > 0)
  assert.deepEqual((await pull(b, page.since)).data, { habits: [], logs: [], challenges: [], since: page.since, more: false })
})

test('sync: the newer change wins, whatever order the phones push in; a clock set ahead is capped', async () => {
  const { a, b } = await twoPhones()
  const water = habit()
  await push(a, { habits: [water] })
  await push(b, { habits: [{ ...water, name: 'Newer name', updatedAt: minutesAgo(1) }] })
  await push(a, { habits: [{ ...water, name: 'Older name', updatedAt: minutesAgo(5) }] })
  assert.equal((await pull(a)).data.habits[0].name, 'Newer name')

  await push(a, { habits: [{ ...water, name: 'From the future', updatedAt: '2099-01-01T00:00:00.000Z' }] })
  const stored = (await pull(a)).data.habits[0]
  assert.equal(stored.name, 'From the future')
  assert.ok(new Date(stored.updatedAt).getTime() <= Date.now(), 'capped at the server time')
  await push(b, { habits: [{ ...water, name: 'Later, honest clock', updatedAt: new Date(Date.now() + 1_000).toISOString() }] })
  assert.equal((await pull(a)).data.habits[0].name, 'Later, honest clock', 'the wrong clock doesn’t win for ever')
})

test('sync: deleting a habit removes its check-ins everywhere, and it stays deleted; a day can be checked again', async () => {
  const { a, b } = await twoPhones()
  const water = habit()
  const day = (date: string, value: number, minutes = 8) => ({ habitId: water.id, date, deleted: false, updatedAt: minutesAgo(minutes), value })
  await push(a, { habits: [water], logs: [day('2026-12-01', 1), day('2026-12-02', 1)] })
  const { since } = (await pull(b)).data

  await push(a, { logs: [{ habitId: water.id, date: '2026-12-02', deleted: true, updatedAt: minutesAgo(7) }] })
  await push(b, { logs: [day('2026-12-02', 3, 6)] })
  const rechecked = (await pull(a, since)).data.logs
  assert.deepEqual(rechecked.map((log: { date: string; value: number }) => [log.date, log.value]), [['2026-12-02', 3]], 'a day comes back when checked again')

  await push(a, { habits: [{ id: water.id, deleted: true, updatedAt: minutesAgo(4) }] })
  const after = (await pull(b, since)).data
  assert.deepEqual(after.habits, [{ id: water.id, deleted: true, updatedAt: after.habits[0].updatedAt }])
  assert.deepEqual(after.logs.map((log: { date: string; deleted: boolean }) => [log.date, log.deleted]).sort(), [['2026-12-01', true], ['2026-12-02', true]])

  await push(b, { habits: [{ ...water, name: 'Edited offline', updatedAt: minutesAgo(1) }], logs: [day('2026-12-03', 1, 1)] })
  const final = (await pull(b)).data
  assert.equal(final.habits[0].deleted, true, 'an edit after the deletion doesn’t bring it back')
  assert.ok(final.logs.every((log: { deleted: boolean }) => log.deleted), 'no check-ins for a deleted habit')
})

test('sync: another user’s records are never shown or changed, even with the same ids', async () => {
  const owner = await twoPhones()
  const stranger = await helpers.register()
  const water = habit()
  await push(owner.a, { habits: [water] })

  await push(stranger.accessToken, {
    habits: [{ ...water, name: 'Hijacked', updatedAt: minutesAgo(1) }],
    logs: [{ habitId: water.id, date: '2026-12-05', deleted: false, updatedAt: minutesAgo(1), value: 9 }],
    challenges: [{ id: randomUUID(), deleted: false, updatedAt: minutesAgo(1), title: 'Sneaky link', duration: 7, startDate: '2026-12-01', habitId: water.id, completedDates: [] }],
  })
  const theirs = (await pull(stranger.accessToken)).data
  assert.deepEqual(theirs.habits, [])
  assert.deepEqual(theirs.logs, [])
  assert.equal(theirs.challenges[0].habitId, null, 'a challenge can’t point at someone else’s habit')

  const mine = (await pull(owner.a)).data
  assert.equal(mine.habits[0].name, 'Drink water')
  assert.deepEqual(mine.logs, [])
})

test('sync: 500 records a page; `more` says to ask again', async () => {
  const { a, b } = await twoPhones()
  const water = habit()
  const days = Array.from({ length: 504 }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10))
  const logs = days.map((date) => ({ habitId: water.id, date, deleted: false, updatedAt: minutesAgo(5), value: 1 }))
  await push(a, { habits: [water], logs: logs.slice(0, 99) })
  for (let i = 99; i < logs.length; i += 100) assert.equal((await push(a, { logs: logs.slice(i, i + 100) })).status, 204)

  const first = (await pull(b)).data
  assert.equal(first.habits.length + first.logs.length, 500)
  assert.equal(first.more, true)
  const second = (await pull(b, first.since)).data
  assert.equal(second.logs.length, 5)
  assert.equal(second.more, false)
})

test('sync: old deletions are removed after 90 days; a phone away longer must download everything again', async () => {
  const { userId, a } = await twoPhones()
  const water = habit()
  await push(a, { habits: [water] })
  const { since } = (await pull(a)).data
  await push(a, { habits: [{ id: water.id, deleted: true, updatedAt: minutesAgo(1) }] })
  await prisma.habit.update({ where: { id: water.id }, data: { deletedAt: new Date(Date.now() - 91 * 86_400_000) } })

  await provider(api, 'modules/habits/jobs/prune-deleted.job', PruneDeletedJob).run()
  assert.equal(await prisma.habit.count({ where: { userId } }), 0)
  assert.equal(errorCode(await pull(a, since)), 'RESYNC_REQUIRED')
  assert.equal((await pull(a)).status, 200, 'downloading everything again works')
})

test('sync: every field is checked; at most 100 changes a push; signed in only', async () => {
  const { a } = await twoPhones()
  const bad = [
    { habits: [habit({ name: 'W' })] },
    { habits: [habit({ days: [1, 1] })] },
    { habits: [habit({ reminder: '25:00' })] },
    { habits: [habit({ startDate: '2026-02-30' })] },
    { habits: [habit({ kind: 'bad' })] },
    { habits: [habit({ userId: randomUUID() })] },
    { habits: [habit({ deleted: undefined })] },
    { logs: [{ habitId: randomUUID(), date: '2026-12-01', deleted: false, updatedAt: minutesAgo(1), value: -1 }] },
    { habits: [habit(), { id: 'not-a-uuid', deleted: true, updatedAt: minutesAgo(1) }] },
  ]
  for (const body of bad) assert.equal(errorCode(await push(a, body)), 'VALIDATION', JSON.stringify(body))
  const twice = habit()
  assert.equal(errorCode(await push(a, { habits: [twice, twice] })), 'VALIDATION')
  assert.equal(errorCode(await push(a, { habits: [habit()], logs: Array.from({ length: 100 }, (_, i) => ({ habitId: twice.id, date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), deleted: true, updatedAt: minutesAgo(1) })) })), 'TOO_MANY_CHANGES')
  assert.equal(errorCode(await pull(a, -1)), 'VALIDATION')
  assert.equal(errorCode(await api.call('GET', '/habits/changes')), 'UNAUTHENTICATED')
})
