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
