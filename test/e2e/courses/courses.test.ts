import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { adminHelpers } from '../../support/admin'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'
import { waitFor } from '../../support/wait'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
let admins: ReturnType<typeof adminHelpers>
let adminToken: string
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
  admins = adminHelpers(api, prisma, helpers)
  adminToken = (await admins.adminSignIn((await admins.createAdmin()).email)).accessToken
})
after(() => api.app.close())

const admin = (method: string, path: string, body?: unknown) => admins.call(method, `/admin/courses${path}`, body, adminToken)
const course = (fields: Record<string, unknown> = {}) => ({
  title: 'Build habits that last',
  summary: 'Small daily actions that turn into routines.',
  category: 'Habits',
  published: true,
  steps: [
    { title: 'Start tiny', body: 'Pick a habit so small it feels easy: one page, one glass of water.' },
    { title: 'Stack it', body: 'Attach the habit to something you already do, like your morning coffee.' },
  ],
  ...fields,
})
const done = (token: string, courseId: string, stepId: string) => api.call('POST', `/courses/${courseId}/steps/${stepId}/done`, undefined, token)

test('courses: a published course reaches users, who mark steps done', async () => {
  const created = await admin('POST', '', course())
  assert.equal(created.status, 201)
  const { id, steps } = created.data
  assert.deepEqual(steps.map((step: { title: string }) => step.title), ['Start tiny', 'Stack it'])
  assert.ok(await prisma.auditLog.findFirst({ where: { action: 'courses.create', targetId: id } }))

  const user = await helpers.register()
  const listed = (await api.call('GET', '/courses', undefined, user.accessToken)).data.items.find((item: { id: string }) => item.id === id)
  assert.deepEqual(listed, { id, title: 'Build habits that last', summary: course().summary, category: 'Habits', steps: 2, done: 0 })

  assert.equal((await done(user.accessToken, id, steps[0].id)).status, 204)
  assert.equal((await done(user.accessToken, id, steps[0].id)).status, 204, 'twice is fine')
  const opened = (await api.call('GET', `/courses/${id}`, undefined, user.accessToken)).data
  assert.deepEqual(opened.steps.map((step: { done: boolean }) => step.done), [true, false])
  assert.equal(opened.steps[0].body, course().steps[0].body)
  const other = await helpers.register()
  assert.equal((await api.call('GET', `/courses/${id}`, undefined, other.accessToken)).data.steps[0].done, false, 'progress is per person')
})

test('courses: editing keeps progress on kept steps, reorders, adds and removes; unpublished courses are hidden', async () => {
  const { id, steps } = (await admin('POST', '', course())).data
  const user = await helpers.register()
  await done(user.accessToken, id, steps[0].id)
  await done(user.accessToken, id, steps[1].id)

  const edited = await admin('PUT', `/${id}`, course({ steps: [{ title: 'Reward yourself', body: 'Celebrate right after.' }, { ...course().steps[0], id: steps[0].id }] }))
  assert.equal(edited.status, 200)
  assert.deepEqual(edited.data.steps.map((step: { title: string }) => step.title), ['Reward yourself', 'Start tiny'])
  assert.equal(edited.data.steps[1].id, steps[0].id)
  const opened = (await api.call('GET', `/courses/${id}`, undefined, user.accessToken)).data
  assert.deepEqual(opened.steps.map((step: { done: boolean }) => step.done), [false, true])

  await admin('PUT', `/${id}`, course({ published: false, steps: [{ id: steps[0].id, title: 'Start tiny', body: 'x' }] }))
  assert.equal(errorCode(await api.call('GET', `/courses/${id}`, undefined, user.accessToken)), 'NOT_FOUND')
  assert.equal(errorCode(await done(user.accessToken, id, steps[0].id)), 'NOT_FOUND')
  assert.ok(!(await api.call('GET', '/courses', undefined, user.accessToken)).data.items.some((item: { id: string }) => item.id === id))
  assert.equal((await admin('GET', `/${id}`)).data.published, false, 'admins still see it')
})

test('courses: deleting removes steps and progress; bad input and other courses’ steps are refused', async () => {
  const first = (await admin('POST', '', course())).data
  const second = (await admin('POST', '', course())).data
  const user = await helpers.register()
  await done(user.accessToken, first.id, first.steps[0].id)
  assert.equal(errorCode(await done(user.accessToken, first.id, second.steps[0].id)), 'NOT_FOUND')
  assert.equal(errorCode(await admin('PUT', `/${first.id}`, course({ steps: [{ ...course().steps[0], id: second.steps[0].id }] }))), 'UNKNOWN_STEP')

  assert.equal((await admin('DELETE', `/${first.id}`)).status, 204)
  assert.equal(await prisma.courseStepDone.count({ where: { userId: user.user.id } }), 0)
  assert.equal(errorCode(await admin('DELETE', `/${first.id}`)), 'NOT_FOUND')
  assert.equal(errorCode(await admin('PUT', `/${randomUUID()}`, course())), 'NOT_FOUND')

  for (const body of [course({ steps: [] }), course({ title: '' }), course({ category: ' ' }), course({ steps: [{ title: '', body: 'x' }] }), course({ steps: [{ title: 'a', body: 'x'.repeat(10_001) }] }), course({ extra: 1 })]) {
    assert.equal(errorCode(await admin('POST', '', body)), 'VALIDATION')
  }
  assert.equal(errorCode(await api.call('GET', '/admin/courses', undefined, user.accessToken)), 'FORBIDDEN')
  assert.equal(errorCode(await api.call('GET', '/courses')), 'UNAUTHENTICATED')
})

test('courses: a draft may have no steps yet; files upload straight to storage and count once confirmed', async () => {
  const draft = await admin('POST', '', course({ published: false, steps: [], summary: '' }))
  assert.equal(draft.status, 201, JSON.stringify(draft.data))
  const { id } = draft.data
  const { steps } = (await admin('PUT', `/${id}`, course())).data
  assert.equal(steps.length, 2)

  const bytes = Buffer.from('%PDF a weekly budget')
  const file = (size: number) => ({ name: 'Weekly budget.pdf', type: 'application/pdf', size })
  const added = await admin('POST', `/${id}/files`, file(bytes.length))
  assert.equal(added.status, 201, JSON.stringify(added.data))
  const { upload, id: fileId } = added.data
  assert.equal(errorCode(await admin('POST', `/${id}/files/${fileId}/uploaded`)), 'UPLOAD_INCOMPLETE', 'nothing arrived yet')
  assert.deepEqual((await admin('GET', `/${id}`)).data.files, [], 'an unfinished upload is not shown')
  assert.equal((await fetch(upload.url, { method: upload.method, headers: upload.headers, body: bytes })).status, 200)
  assert.equal((await admin('POST', `/${id}/files/${fileId}/uploaded`)).status, 200)
  assert.deepEqual((await admin('GET', `/${id}`)).data.files, [{ id: fileId, ...file(bytes.length) }])

  const user = await helpers.register()
  const view = (await api.call('GET', `/courses/${id}`, undefined, user.accessToken)).data
  assert.equal(view.files[0].name, 'Weekly budget.pdf')
  const link = await api.call('GET', `/courses/${id}/files/${fileId}/link`, undefined, user.accessToken)
  assert.equal(await (await fetch(link.data.url)).text(), bytes.toString())
  await admin('PUT', `/${id}`, course({ published: false }))
  assert.equal(errorCode(await api.call('GET', `/courses/${id}/files/${fileId}/link`, undefined, user.accessToken)), 'NOT_FOUND', 'drafts are hidden')

  const second = (await admin('POST', `/${id}/files`, file(3))).data
  assert.equal((await admin('DELETE', `/${id}/files/${second.id}`)).status, 204)
  assert.equal(errorCode(await admin('DELETE', `/${id}/files/${second.id}`)), 'NOT_FOUND')
  assert.equal((await admin('DELETE', `/${id}`)).status, 204)
  await waitFor(async () => (await fetch(link.data.url)).status === 404)
  for (const body of [file(0), file(600 * 1024 * 1024), { ...file(5), type: 'pdf' }]) assert.equal(errorCode(await admin('POST', `/${id}/files`, body)), 'VALIDATION')
  assert.equal(errorCode(await admin('POST', `/${id}/files`, file(5))), 'NOT_FOUND')
})
