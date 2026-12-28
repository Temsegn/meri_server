import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { ObjectStorage } from '../../../src/core/storage/object-storage.service'
import { FileStorageJobs } from '../../../src/modules/files/jobs/file-storage.jobs'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
let jobs: FileStorageJobs
let storage: ObjectStorage
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  jobs = provider(api, 'modules/files/jobs/file-storage.jobs', FileStorageJobs)
  storage = provider(api, 'core/storage/object-storage.service', ObjectStorage)
  helpers = authHelpers(api, prisma)
})
after(() => api.app.close())

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const bytes = Buffer.from('%PDF-1.4 receipt for teff, 2,400 birr')
const file = (fields: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  name: 'Receipt.pdf',
  type: 'application/pdf',
  size: bytes.length,
  folder: 'Receipts',
  createdAt: minutesAgo(30),
  ...fields,
})

const start = (token: string, body: unknown) => api.call('POST', '/files/uploads', body, token)
const complete = (token: string, id: string) => api.call('POST', `/files/${id}/complete`, undefined, token)
const push = (token: string, files: unknown[]) => api.call('POST', '/files/changes', { files }, token)
const pull = (token: string, since = 0) => api.call('GET', `/files/changes?since=${since}`, undefined, token)
const put = (upload: { url: string; headers: Record<string, string> }, body: Buffer) =>
  fetch(upload.url, { method: 'PUT', headers: upload.headers, body })
/** Whether storage holds the key, asked directly as the server does. */
const objectStatus = async (key: string) => ((await storage.size(key)) === null ? 404 : 200)

async function twoPhones() {
  const first = await helpers.register(undefined, '258036', 'Phone A')
  const second = await helpers.signIn(first.email, first.pin, 'Phone B')
  return { userId: first.user.id, a: first.accessToken, b: second.accessToken }
}

/** Uploads `bytes` the way the phone does: ask for a link, PUT, confirm. */
async function upload(token: string, fields: Record<string, unknown> = {}) {
  const body = file(fields)
  const { data } = await start(token, body)
  assert.equal((await put(data.upload, bytes)).status, 200)
  assert.equal((await complete(token, body.id)).status, 200)
  return body
}

test('files: an upload reaches the other phone only once confirmed, and downloads under its name', async () => {
  const { a, b } = await twoPhones()
  const receipt = file()
  const started = await start(a, receipt)
  assert.equal(started.status, 201)
  assert.equal(started.data.upload.method, 'PUT')
  assert.deepEqual((await pull(b)).data.files, [], 'an unconfirmed upload is not listed')
  assert.equal(errorCode(await complete(a, receipt.id)), 'NOT_UPLOADED')

  assert.equal((await put(started.data.upload, bytes)).status, 200)
  const { createdAt, ...rest } = receipt
  const confirmed = await complete(a, receipt.id)
  assert.deepEqual(confirmed.data, { ...rest, createdAt, updatedAt: confirmed.data.updatedAt, deleted: false })
  assert.deepEqual((await complete(a, receipt.id)).data, confirmed.data, 'confirming twice is harmless')
  assert.deepEqual((await pull(b)).data.files, [confirmed.data])

  const link = (await api.call('GET', `/files/${receipt.id}/download`, undefined, b)).data
  const res = await fetch(link.url)
  assert.equal(res.status, 200)
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes)
  assert.match(res.headers.get('content-disposition') ?? '', /Receipt\.pdf/)
})

test('files: an upload of the wrong size is thrown away and must be sent again', async () => {
  const { userId, a } = await twoPhones()
  const receipt = file()
  const { upload: link } = (await start(a, receipt)).data
  await put(link, Buffer.concat([bytes, Buffer.from(' and more')]))
  assert.equal(errorCode(await complete(a, receipt.id)), 'SIZE_MISMATCH')

  const again = (await start(a, receipt)).data.upload
  await put(again, bytes)
  assert.equal((await complete(a, receipt.id)).status, 200)
  assert.equal((await prisma.userFile.findFirstOrThrow({ where: { userId } })).status, 'ready')
})

test('files: renames and moves sync, newest first; a deleted file’s bytes are removed', async () => {
  const { userId, a, b } = await twoPhones()
  const receipt = await upload(a)
  await push(b, [{ id: receipt.id, deleted: false, updatedAt: minutesAgo(2), name: 'Teff receipt.pdf', folder: 'Market' }])
  await push(a, [{ id: receipt.id, deleted: false, updatedAt: minutesAgo(5), name: 'Older.pdf' }])
  const [renamed] = (await pull(a)).data.files
  assert.equal(renamed.name, 'Teff receipt.pdf')
  assert.equal(renamed.folder, 'Market')

  const key = `users/${userId}/${receipt.id}`
  assert.equal(await objectStatus(key), 200)
  await push(a, [{ id: receipt.id, deleted: true, updatedAt: minutesAgo(1) }])
  const [gone] = (await pull(b)).data.files
  assert.deepEqual(gone, { id: receipt.id, deleted: true, updatedAt: gone.updatedAt })
  assert.equal(errorCode(await api.call('GET', `/files/${receipt.id}/download`, undefined, a)), 'NOT_FOUND')
  await prisma.job.findFirstOrThrow({ where: { type: 'files.delete-object', payload: { equals: { key } } } })
  await storage.delete(key) // what that background job runs
  assert.equal(await objectStatus(key), 404)
})

test('files: storage is limited to 25 MB a file and 2 GB a person', async () => {
  const { userId, a } = await twoPhones()
  assert.equal(errorCode(await start(a, file({ size: 25 * 1024 * 1024 + 1 }))), 'VALIDATION')
  await prisma.userFile.create({
    data: { id: randomUUID(), userId, name: 'Backup.zip', type: 'application/zip', size: 2 * 1024 * 1024 * 1024 - 10, status: 'ready', createdAt: new Date(), updatedAt: new Date() },
  })
  assert.equal(errorCode(await start(a, file({ size: 11 }))), 'STORAGE_FULL')
  assert.equal((await start(a, file({ size: 10 }))).status, 201)
})

test('files: another user’s files are never shown, changed, downloaded or overwritten', async () => {
  const owner = await twoPhones()
  const stranger = (await helpers.register()).accessToken
  const receipt = await upload(owner.a)
  assert.equal(errorCode(await start(stranger, file({ id: receipt.id }))), 'FILE_EXISTS')
  assert.equal(errorCode(await start(owner.a, file({ id: receipt.id }))), 'FILE_EXISTS', 'a finished file is never replaced')
  await push(stranger, [{ id: receipt.id, deleted: true, updatedAt: minutesAgo(1) }])
  assert.deepEqual((await pull(stranger)).data.files, [])
  assert.equal(errorCode(await complete(stranger, receipt.id)), 'NOT_FOUND')
  assert.equal(errorCode(await api.call('GET', `/files/${receipt.id}/download`, undefined, stranger)), 'NOT_FOUND')
  assert.equal((await pull(owner.a)).data.files[0].deleted, false)
})

test('files: unfinished uploads expire after a day; old deletions are pruned after 90 days', async () => {
  const { userId, a } = await twoPhones()
  const expiry = (id: string) => prisma.job.findFirstOrThrow({ where: { type: 'files.expire-upload', payload: { path: ['id'], equals: id } } })
  const stale = file()
  await put((await start(a, stale)).data.upload, bytes)
  const job = await expiry(stale.id)
  assert.ok(Math.abs(job.runAt.getTime() - Date.now() - 24 * 3_600_000) < 60_000, 'an upload has a day to be confirmed')
  const key = `users/${userId}/${stale.id}`
  await jobs.expireUpload({ id: stale.id, key })
  assert.equal(await prisma.userFile.count({ where: { id: stale.id } }), 0)
  assert.equal(await objectStatus(key), 404, 'its bytes are gone too')

  const receipt = await upload(a)
  await jobs.expireUpload({ id: receipt.id, key: `users/${userId}/${receipt.id}` })
  assert.equal(await prisma.userFile.count({ where: { id: receipt.id } }), 1, 'a confirmed file never expires')
  const { since } = (await pull(a)).data
  await push(a, [{ id: receipt.id, deleted: true, updatedAt: minutesAgo(1) }])
  await prisma.userFile.update({ where: { id: receipt.id }, data: { deletedAt: new Date(Date.now() - 91 * 86_400_000) } })
  await jobs.pruneDeleted()
  assert.equal(await prisma.userFile.count({ where: { userId } }), 0)
  assert.equal(errorCode(await pull(a, since)), 'RESYNC_REQUIRED')
})

test('files: every field is checked; files are only added by uploading; signed in only', async () => {
  const { a } = await twoPhones()
  const bad = [file({ name: '' }), file({ type: 'pdf' }), file({ size: 0 }), file({ id: 'f-1' }), file({ folder: 'x'.repeat(61) }), file({ status: 'ready' })]
  for (const body of bad) assert.equal(errorCode(await start(a, body)), 'VALIDATION', JSON.stringify(body))
  await push(a, [{ id: randomUUID(), deleted: false, updatedAt: minutesAgo(1), name: 'Made up.pdf' }])
  assert.deepEqual((await pull(a)).data.files, [])
  assert.equal(errorCode(await push(a, [{ id: randomUUID(), deleted: false, updatedAt: minutesAgo(1), name: 'x', size: 5 }])), 'VALIDATION')
  assert.equal(errorCode(await api.call('GET', '/files/changes')), 'UNAUTHENTICATED')
})
