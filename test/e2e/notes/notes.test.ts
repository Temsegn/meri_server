import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { PruneDeletedNotesJob } from '../../../src/modules/notes/jobs/prune-deleted-notes.job'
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

const push = (token: string, notes: unknown[]) => api.call('POST', '/notes/changes', { notes }, token)
const pull = (token: string, since = 0) => api.call('GET', `/notes/changes?since=${since}`, undefined, token)
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const note = (fields: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  deleted: false,
  createdAt: minutesAgo(60),
  updatedAt: minutesAgo(10),
  title: 'Shopping',
  content: 'Teff, coffee, **berbere**',
  category: 'Personal',
  folder: 'Home',
  tags: ['market', 'weekly'],
  pinned: true,
  favorite: false,
  checklist: [
    { id: 'c1', text: 'Teff', done: true },
    { id: 'c2', text: 'Coffee', done: false },
  ],
  ...fields,
})

async function twoPhones() {
  const first = await helpers.register(undefined, '258036', 'Phone A')
  const second = await helpers.signIn(first.email, first.pin, 'Phone B')
  return { userId: first.user.id, a: first.accessToken, b: second.accessToken }
}

test('notes: a note with its checklist reaches the other phone as written', async () => {
  const { a, b } = await twoPhones()
  const shopping = note()
  const { folder: _, tags: __, favorite: ___, checklist: ____, ...plain } = note({ title: '', content: 'Just a thought' })
  assert.equal((await push(a, [shopping, plain])).status, 204)

  const page = (await pull(b)).data
  assert.deepEqual(page.notes, [shopping, { ...plain, folder: null, tags: [], favorite: false, checklist: [] }])
  assert.deepEqual((await pull(b, page.since)).data, { notes: [], since: page.since, more: false })
})

test('notes: the newer edit wins; a deleted note loses its text and stays deleted', async () => {
  const { userId, a, b } = await twoPhones()
  const shopping = note()
  await push(a, [shopping])
  await push(b, [{ ...shopping, content: 'Newer', updatedAt: minutesAgo(2) }])
  await push(a, [{ ...shopping, content: 'Older', updatedAt: minutesAgo(5) }])
  assert.equal((await pull(a)).data.notes[0].content, 'Newer')

  await push(a, [{ id: shopping.id, deleted: true, updatedAt: minutesAgo(1) }])
  await push(b, [{ ...shopping, content: 'Edited offline', updatedAt: new Date().toISOString() }])
  const [gone] = (await pull(b)).data.notes
  assert.deepEqual(gone, { id: shopping.id, deleted: true, updatedAt: gone.updatedAt })
  const row = await prisma.note.findFirstOrThrow({ where: { userId } })
  assert.equal(row.content, '', 'the text of a deleted note is not kept')
})

test('notes: another user’s notes are never shown or changed', async () => {
  const owner = await twoPhones()
  const stranger = await helpers.register()
  const shopping = note()
  await push(owner.a, [shopping])
  await push(stranger.accessToken, [{ ...shopping, content: 'Hijacked', updatedAt: minutesAgo(1) }])
  await push(stranger.accessToken, [{ id: shopping.id, deleted: true, updatedAt: minutesAgo(1) }])
  assert.deepEqual((await pull(stranger.accessToken)).data.notes, [])
  assert.equal((await pull(owner.a)).data.notes[0].content, shopping.content)
})

test('notes: old deletions are removed after 90 days; a phone away longer must download everything again', async () => {
  const { userId, a } = await twoPhones()
  const shopping = note()
  await push(a, [shopping])
  const { since } = (await pull(a)).data
  await push(a, [{ id: shopping.id, deleted: true, updatedAt: minutesAgo(1) }])
  await prisma.note.update({ where: { id: shopping.id }, data: { deletedAt: new Date(Date.now() - 91 * 86_400_000) } })
  await provider(api, 'modules/notes/jobs/prune-deleted-notes.job', PruneDeletedNotesJob).run()
  assert.equal(await prisma.note.count({ where: { userId } }), 0)
  assert.equal(errorCode(await pull(a, since)), 'RESYNC_REQUIRED')
})

test('notes: every field is checked; at most 100 notes a push; signed in only', async () => {
  const { a } = await twoPhones()
  const bad = [
    note({ content: 'x'.repeat(20_001) }),
    note({ category: '' }),
    note({ tags: ['a', 'A'] }),
    note({ tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }),
    note({ checklist: [{ id: 'c1', text: 'a', done: false }, { id: 'c1', text: 'b', done: false }] }),
    note({ checklist: [{ id: 'c1', text: 'a' }] }),
    note({ createdAt: 'yesterday' }),
    note({ id: 'n-1234' }),
    note({ userId: randomUUID() }),
  ]
  for (const body of bad) assert.equal(errorCode(await push(a, [body])), 'VALIDATION', JSON.stringify(body).slice(0, 100))
  assert.equal(errorCode(await push(a, Array.from({ length: 101 }, () => ({ id: randomUUID(), deleted: true, updatedAt: minutesAgo(1) })))), 'VALIDATION')
  assert.equal(errorCode(await api.call('GET', '/notes/changes')), 'UNAUTHENTICATED')
})
