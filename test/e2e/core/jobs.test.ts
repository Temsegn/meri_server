import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { defineEvent, EventBus } from '../../../src/core/queue/event-bus.service'
import { JobQueue } from '../../../src/core/queue/job-queue.service'
import { provider, startApi, type TestApi } from '../../support/app'
import { waitFor } from '../../support/wait'

let one: TestApi
let two: TestApi
let prisma: PrismaService
const queue = (api: TestApi) => provider(api, 'core/queue/job-queue.service', JobQueue)
const events = (api: TestApi) => provider(api, 'core/queue/event-bus.service', EventBus)

before(async () => {
  ;[one, two] = await Promise.all([startApi(), startApi()])
  prisma = provider(one, 'core/database/prisma.service', PrismaService)
})
after(() => Promise.all([one.app.close(), two.app.close()]))

const jobsLeft = (type: string) => prisma.job.count({ where: { type, failedAt: null } })
/** Each run uses its own names, so earlier runs' leftovers never matter. */
const unique = (name: string) => `${name}.${randomUUID()}`

test('a job runs once and is deleted, even with two workers polling', async () => {
  const type = unique('test.count')
  const runs = new Map<number, number>()
  for (const api of [one, two]) queue(api).handle<{ n: number }>(type, async ({ n }) => void runs.set(n, (runs.get(n) ?? 0) + 1))
  await prisma.job.createMany({ data: Array.from({ length: 60 }, (_, n) => ({ type, payload: { n } })) })
  await waitFor(async () => (await jobsLeft(type)) === 0)
  assert.equal(runs.size, 60)
  assert.ok([...runs.values()].every((times) => times === 1))
})

test('a failing job is retried later, and kept with its error once it gives up', async () => {
  const type = unique('test.fails')
  for (const api of [one, two]) queue(api).handle(type, () => Promise.reject(new Error('provider down')), { maxAttempts: 1 })
  await queue(one).add(type, { x: 1 })
  await waitFor(async () => (await prisma.job.count({ where: { type, failedAt: { not: null } } })) === 1)
  const job = await prisma.job.findFirstOrThrow({ where: { type } })
  assert.equal(job.lastError, 'provider down')
  assert.equal(job.attempts, 1)
})

test('a failing job waits longer each time, then succeeds', async () => {
  const type = unique('test.flaky')
  let calls = 0
  const flaky = async () => {
    if (++calls === 1) throw new Error('busy')
  }
  for (const api of [one, two]) queue(api).handle(type, flaky, { maxAttempts: 3 })
  await queue(one).add(type, {})
  await waitFor(async () => (await prisma.job.findFirst({ where: { type, lastError: 'busy' } })) !== null)
  const waiting = await prisma.job.findFirstOrThrow({ where: { type } })
  const delay = waiting.runAt.getTime() - Date.now()
  assert.ok(delay > 5_000 && delay <= 10_000, `first retry about 10 s later, was ${delay} ms`)
  assert.equal(waiting.lockedUntil, null)
  await prisma.job.update({ where: { id: waiting.id }, data: { runAt: new Date() } })
  await waitFor(async () => (await jobsLeft(type)) === 0)
  assert.equal(calls, 2)
})

test('a worker that dies mid-job: the job waits out its lease, then another worker runs it once', async () => {
  const type = unique('test.orphan')
  const ran: string[] = []
  for (const api of [one, two]) queue(api).handle<{ name: string }>(type, async ({ name }) => void ran.push(name), { maxAttempts: 3 })
  // Claimed by a worker that was killed: one lease has run out, the other has not.
  await prisma.job.createMany({
    data: [
      { type, payload: { name: 'expired' }, attempts: 1, lockedUntil: new Date(Date.now() - 1_000) },
      { type, payload: { name: 'leased' }, attempts: 1, lockedUntil: new Date(Date.now() + 60_000) },
    ],
  })
  await waitFor(async () => ran.includes('expired'))
  await new Promise((resolve) => setTimeout(resolve, 1_500))
  assert.deepEqual(ran, ['expired'], 'a job still under its lease is left alone')
  assert.equal(await jobsLeft(type), 1)
})

test('events reach every subscriber, and only if the publishing change was saved', async () => {
  const Paid = defineEvent<{ id: string }>(unique('test.paid'))
  const heard: string[] = []
  for (const api of [one, two]) {
    const bus = events(api)
    bus.subscribe(Paid, 'test.premium', async ({ id }) => void heard.push(`premium:${id}`))
    bus.subscribe(Paid, 'test.rewards', async ({ id }) => void heard.push(`rewards:${id}`))
  }
  const bus = events(one)
  await prisma.$transaction((tx) => bus.publish(tx, Paid, { id: 'kept' }))
  await assert.rejects(
    prisma.$transaction(async (tx) => {
      await bus.publish(tx, Paid, { id: 'rolled-back' })
      throw new Error('change failed')
    }),
  )
  await waitFor(async () => heard.length === 2)
  assert.deepEqual(heard.sort(), ['premium:kept', 'rewards:kept'])
})
