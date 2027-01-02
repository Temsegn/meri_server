import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { adminHelpers } from '../../support/admin'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
let admins: ReturnType<typeof adminHelpers>
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
  admins = adminHelpers(api, prisma, helpers)
})
after(() => api.app.close())

test('admin payments: one user’s payments, newest first, filtered by status; audited; super admins only', async () => {
  const admin = await admins.createAdmin()
  const { accessToken } = await admins.adminSignIn(admin.email)
  const user = await helpers.register()
  const failed = await prisma.payment.create({ data: { userId: user.user.id, plan: 'SIX_MONTHS', amountSantim: 38_000, status: 'failed', settledAt: new Date() } })
  const paid = await prisma.payment.create({ data: { userId: user.user.id, plan: 'ONE_YEAR', amountSantim: 60_000, status: 'paid', chapaRef: 'APqDvYw1okk2', settledAt: new Date() } })

  const all = await admins.call('GET', `/admin/payments?userId=${user.user.id}`, undefined, accessToken)
  assert.equal(all.status, 200)
  assert.deepEqual(all.data.items.map((item: { id: string }) => item.id), [paid.id, failed.id])
  assert.deepEqual(Object.keys(all.data.items[0]).sort(), ['amountEtb', 'chapaRef', 'createdAt', 'id', 'plan', 'planName', 'settledAt', 'status', 'userId', 'userName'])
  assert.deepEqual([all.data.items[0].amountEtb, all.data.items[0].chapaRef, all.data.nextCursor], [600, 'APqDvYw1okk2', null])

  const onlyPaid = await admins.call('GET', `/admin/payments?userId=${user.user.id}&status=paid`, undefined, accessToken)
  assert.deepEqual(onlyPaid.data.items.map((item: { id: string }) => item.id), [paid.id])
  assert.ok(await prisma.auditLog.findFirst({ where: { actorId: admin.id, action: 'payments.list', targetId: user.user.id } }))

  assert.equal(errorCode(await admins.call('GET', '/admin/payments?status=refunded', undefined, accessToken)), 'VALIDATION')
  assert.equal(errorCode(await api.call('GET', '/admin/payments', undefined, user.accessToken)), 'FORBIDDEN')
})
