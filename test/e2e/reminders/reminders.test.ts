import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { PruneDeletedAlarmsJob } from '../../../src/modules/reminders/jobs/prune-deleted-alarms.job'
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

const push = (token: string, alarms: unknown[]) => api.call('POST', '/reminders/changes', { alarms }, token)
const pull = (token: string, since = 0) => api.call('GET', `/reminders/changes?since=${since}`, undefined, token)
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const alarm = (fields: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  deleted: false,
  updatedAt: minutesAgo(10),
  time: '06:30',
  label: 'Wake up',
  days: [1, 2, 3, 4, 5],
  enabled: true,
  snoozeMinutes: 20,
  ...fields,
})

async function twoPhones() {
  const first = await helpers.register(undefined, '258036', 'Phone A')
  const second = await helpers.signIn(first.email, first.pin, 'Phone B')
  return { userId: first.user.id, a: first.accessToken, b: second.accessToken }
}

test('alarms: what one phone sets, the other gets; the newer change wins', async () => {
  const { a, b } = await twoPhones()
  const wake = alarm()
  const { label: _, ...once } = alarm({ days: [], time: '14:00' })
  assert.equal((await push(a, [wake, once])).status, 204)
  const page = (await pull(b)).data
  assert.deepEqual(page.alarms, [wake, { ...once, label: '' }])

  await push(b, [{ ...wake, enabled: false, updatedAt: minutesAgo(2) }])
  await push(a, [{ ...wake, time: '07:00', updatedAt: minutesAgo(5) }])
  const [synced] = (await pull(a, page.since)).data.alarms
  assert.deepEqual([synced.enabled, synced.time], [false, '06:30'])
})

test('alarms: a deleted alarm stays deleted; another user’s alarms are never shown or changed', async () => {
  const owner = await twoPhones()
  const stranger = await helpers.register()
  const wake = alarm()
  await push(owner.a, [wake])
  await push(stranger.accessToken, [{ ...wake, label: 'Hijacked', updatedAt: minutesAgo(1) }])
  assert.deepEqual((await pull(stranger.accessToken)).data.alarms, [])

  await push(owner.a, [{ id: wake.id, deleted: true, updatedAt: minutesAgo(1) }])
  await push(owner.b, [{ ...wake, updatedAt: new Date().toISOString() }])
  assert.equal((await pull(owner.b)).data.alarms[0].deleted, true)
})

test('alarms: old deletions are removed after 90 days; a phone away longer must download everything again', async () => {
  const { userId, a } = await twoPhones()
  const wake = alarm()
  await push(a, [wake])
  const { since } = (await pull(a)).data
  await push(a, [{ id: wake.id, deleted: true, updatedAt: minutesAgo(1) }])
  await prisma.alarm.update({ where: { id: wake.id }, data: { deletedAt: new Date(Date.now() - 91 * 86_400_000) } })
  await provider(api, 'modules/reminders/jobs/prune-deleted-alarms.job', PruneDeletedAlarmsJob).run()
  assert.equal(await prisma.alarm.count({ where: { userId } }), 0)
  assert.equal(errorCode(await pull(a, since)), 'RESYNC_REQUIRED')
})

test('alarms: every field is checked; signed in only', async () => {
  const { a } = await twoPhones()
  for (const body of [alarm({ time: '24:00' }), alarm({ days: [7] }), alarm({ days: [1, 1] }), alarm({ snoozeMinutes: 5 }), alarm({ label: 'x'.repeat(61) })]) {
    assert.equal(errorCode(await push(a, [body])), 'VALIDATION', JSON.stringify(body))
  }
  assert.equal(errorCode(await api.call('GET', '/reminders/changes')), 'UNAUTHENTICATED')
})
