import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { adminHelpers } from '../../support/admin'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'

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
  assert.deepEqual(listed, { id, title: 'Build habits that last', summary: course().summary, steps: 2, done: 0 })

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

  for (const body of [course({ steps: [] }), course({ title: '' }), course({ steps: [{ title: 'a', body: 'x'.repeat(10_001) }] }), course({ extra: 1 })]) {
    assert.equal(errorCode(await admin('POST', '', body)), 'VALIDATION')
  }
  assert.equal(errorCode(await api.call('GET', '/admin/courses', undefined, user.accessToken)), 'FORBIDDEN')
  assert.equal(errorCode(await api.call('GET', '/courses')), 'UNAUTHENTICATED')
})
