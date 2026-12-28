import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { PruneDeletedTasksJob } from '../../../src/modules/tasks/jobs/prune-deleted-tasks.job'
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

type Changes = { tasks?: unknown[]; reviews?: unknown[] }
const push = (token: string, changes: Changes) => api.call('POST', '/tasks/changes', changes, token)
const pull = (token: string, since = 0) => api.call('GET', `/tasks/changes?since=${since}`, undefined, token)
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const task = (fields: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  deleted: false,
  updatedAt: minutesAgo(10),
  title: 'Call the bank',
  date: '2026-12-24',
  time: '09:30',
  priority: 'high',
  category: 'Work',
  description: 'Ask about the loan',
  reminder: true,
  important: false,
  done: false,
  ...fields,
})
const review = (date: string, minutes: number, fields: Record<string, unknown> = {}) => ({
  date,
  deleted: false,
  updatedAt: minutesAgo(minutes),
  completed: 'Finished the report',
  missed: 'Gym',
  wentWell: 'Focused morning',
  improve: 'Sleep earlier',
  ...fields,
})

async function twoPhones() {
  const first = await helpers.register(undefined, '258036', 'Phone A')
  const second = await helpers.signIn(first.email, first.pin, 'Phone B')
  return { userId: first.user.id, a: first.accessToken, b: second.accessToken }
}

test('tasks: what one phone pushes, the other pulls; optional fields left out come back as null', async () => {
  const { a, b } = await twoPhones()
  assert.deepEqual((await pull(b)).data, { tasks: [], reviews: [], since: 0, more: false })

  const call = task()
  const { time: _, category: __, description: ___, ...bare } = task({ title: 'Buy bread', priority: 'low' })
  const day = review('2026-12-24', 5)
  assert.equal((await push(a, { tasks: [call, bare], reviews: [day] })).status, 204)

  const page = (await pull(b)).data
  assert.deepEqual(page.tasks, [call, { ...bare, time: null, category: null, description: null }])
  assert.deepEqual(page.reviews, [{ ...day, updatedAt: page.reviews[0].updatedAt }])
  assert.deepEqual((await pull(b, page.since)).data, { tasks: [], reviews: [], since: page.since, more: false })
})

test('tasks: the newer change wins; a deleted task stays deleted', async () => {
  const { a, b } = await twoPhones()
  const call = task()
  await push(a, { tasks: [call] })
  await push(b, { tasks: [{ ...call, done: true, updatedAt: minutesAgo(2) }] })
  await push(a, { tasks: [{ ...call, title: 'Older edit', updatedAt: minutesAgo(5) }] })
  const synced = (await pull(a)).data.tasks[0]
  assert.equal(synced.done, true)
  assert.equal(synced.title, 'Call the bank')

  await push(a, { tasks: [{ id: call.id, deleted: true, updatedAt: minutesAgo(1) }] })
  await push(b, { tasks: [{ ...call, title: 'Edited offline', updatedAt: new Date().toISOString() }] })
  assert.deepEqual((await pull(b)).data.tasks, [{ id: call.id, deleted: true, updatedAt: (await pull(b)).data.tasks[0].updatedAt }])
})

test('tasks: one review per day; writing a deleted day again brings it back', async () => {
  const { a, b } = await twoPhones()
  await push(a, { reviews: [review('2026-12-24', 9)] })
  await push(b, { reviews: [review('2026-12-24', 8, { improve: 'Plan the week' })] })
  await push(a, { reviews: [{ date: '2026-12-24', deleted: true, updatedAt: minutesAgo(7) }] })
  await push(b, { reviews: [review('2026-12-24', 6, { missed: '' })] })
  const reviews = (await pull(a)).data.reviews
  assert.equal(reviews.length, 1)
  assert.equal(reviews[0].deleted, false)
  assert.equal(reviews[0].missed, '')
})

test('tasks: another user’s tasks are never shown or changed, even with the same ids or dates', async () => {
  const owner = await twoPhones()
  const stranger = await helpers.register()
  const call = task()
  await push(owner.a, { tasks: [call], reviews: [review('2026-12-24', 5)] })
  await push(stranger.accessToken, { tasks: [{ ...call, title: 'Hijacked', updatedAt: minutesAgo(1) }], reviews: [review('2026-12-24', 1, { completed: 'Theirs' })] })

  const theirs = (await pull(stranger.accessToken)).data
  assert.deepEqual(theirs.tasks, [])
  assert.equal(theirs.reviews[0].completed, 'Theirs', 'the same day is a separate review for each person')
  const mine = (await pull(owner.a)).data
  assert.equal(mine.tasks[0].title, 'Call the bank')
  assert.equal(mine.reviews[0].completed, 'Finished the report')
})

test('tasks: old deletions are removed after 90 days; a phone away longer must download everything again', async () => {
  const { userId, a } = await twoPhones()
  const call = task()
  await push(a, { tasks: [call] })
  const { since } = (await pull(a)).data
  await push(a, { tasks: [{ id: call.id, deleted: true, updatedAt: minutesAgo(1) }] })
  await prisma.task.update({ where: { id: call.id }, data: { deletedAt: new Date(Date.now() - 91 * 86_400_000) } })

  await provider(api, 'modules/tasks/jobs/prune-deleted-tasks.job', PruneDeletedTasksJob).run()
  assert.equal(await prisma.task.count({ where: { userId } }), 0)
  assert.equal(errorCode(await pull(a, since)), 'RESYNC_REQUIRED')
  assert.equal((await pull(a)).status, 200)
})

test('tasks: every field is checked; at most 100 changes a push; signed in only', async () => {
  const { a } = await twoPhones()
  const bad = [
    { tasks: [task({ title: '' })] },
    { tasks: [task({ date: '2026-02-30' })] },
    { tasks: [task({ time: '9:30pm' })] },
    { tasks: [task({ priority: 'urgent' })] },
    { tasks: [task({ done: 'yes' })] },
    { tasks: [task({ userId: randomUUID() })] },
    { reviews: [review('2026-12-24', 1, { completed: 'x'.repeat(2001) })] },
    { reviews: [review('2026-12-24', 1), review('2026-12-24', 2)] },
  ]
  for (const body of bad) assert.equal(errorCode(await push(a, body)), 'VALIDATION', JSON.stringify(body).slice(0, 120))
  const reviews = Array.from({ length: 100 }, (_, i) => review(new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), 1))
  assert.equal(errorCode(await push(a, { tasks: [task()], reviews })), 'TOO_MANY_CHANGES')
  assert.equal(errorCode(await api.call('GET', '/tasks/changes')), 'UNAUTHENTICATED')
})
