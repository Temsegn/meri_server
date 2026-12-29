import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { ChapaService } from '../../../src/core/chapa/chapa.service'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { PaymentsService } from '../../../src/modules/payments/services/payments.service'
import { ADMIN_PASSWORD, adminHelpers } from '../../support/admin'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'
import { waitFor } from '../../support/wait'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
let admins: ReturnType<typeof adminHelpers>
let payments: PaymentsService
let adminToken: string
/** Chapa's fee on the next confirmed payment. */
let chargeSantim: number | undefined

before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
  admins = adminHelpers(api, prisma, helpers)
  payments = provider(api, 'modules/payments/services/payments.service', PaymentsService)
  const chapa = provider(api, 'core/chapa/chapa.service', ChapaService)
  Object.defineProperty(chapa, 'mode', { get: () => 'test' })
  chapa.verify = async (txRef) => {
    const { amountSantim } = await prisma.payment.findUniqueOrThrow({ where: { id: txRef } })
    return { status: 'success', amountSantim, currency: 'ETB', reference: 'ref', mode: 'test', chargeSantim }
  }
  const admin = await admins.createAdmin()
  adminToken = (await admins.adminSignIn(admin.email)).accessToken
})
after(() => api.app.close())

const platform = async () => (await admins.call('GET', '/admin/platform', undefined, adminToken)).data
const passwordConfirm = async () => (await admins.call('POST', '/auth/confirm', { password: ADMIN_PASSWORD }, adminToken)).data.confirmToken as string
const transfer = (userId: string, body: object, token = adminToken) => admins.call('POST', `/admin/users/${userId}/wallet/transfer`, body, token)
async function buyPremium(userId: string, amountSantim = 42_000) {
  const payment = await prisma.payment.create({ data: { userId, plan: 'SIX_MONTHS', amountSantim } })
  await payments.confirm(payment.id)
  return payment.id
}

test('platform: a Premium payment adds to the balance and Chapa’s fee takes from it', async () => {
  const before = await platform()
  const user = await helpers.register()
  chargeSantim = 1_470
  const id = await buyPremium(user.user.id)
  chargeSantim = undefined
  const after = await platform()
  assert.equal(after.balanceSantim - before.balanceSantim, 42_000 - 1_470)
  assert.equal(after.premiumPaymentsSantim - before.premiumPaymentsSantim, 42_000)
  assert.equal(after.chapaFeesSantim - before.chapaFeesSantim, 1_470)
  const { items } = (await admins.call('GET', `/admin/platform/entries?userId=${user.user.id}`, undefined, adminToken)).data
  assert.deepEqual(items.map((entry: { kind: string; amountSantim: number; source: string }) => [entry.kind, entry.amountSantim, entry.source]).sort(), [
    ['payment_fee', -1_470, `payment-fee:${id}`],
    ['premium_payment', 42_000, `payment:${id}`],
  ])
})

test('platform: an invite reward is taken from the platform balance; the wallet checks it', async () => {
  const inviter = await helpers.register()
  await prisma.premiumPeriod.create({ data: { userId: inviter.user.id, startsAt: new Date(), endsAt: new Date(Date.now() + 86_400_000), source: `test:${inviter.user.id}` } })
  const { code } = (await api.call('GET', '/rewards/invite', undefined, inviter.accessToken)).data
  const friend = await helpers.register()
  await api.call('POST', '/rewards/invitation', { code }, friend.accessToken)
  await buyPremium(friend.user.id)
  await waitFor(async () => (await prisma.walletEntry.count({ where: { userId: inviter.user.id } })) === 1)
  const debit = await prisma.platformEntry.findUnique({ where: { source: `invite:${friend.user.id}` } })
  assert.deepEqual([debit?.kind, debit?.amountSantim, debit?.userId], ['invite_reward', -5_000, inviter.user.id])
  assert.equal((await api.call('GET', '/wallet', undefined, inviter.accessToken)).data.verified, true)

  // A reward the platform never paid doesn't check out.
  await prisma.platformEntry.delete({ where: { source: `invite:${friend.user.id}` } })
  assert.equal((await api.call('GET', '/wallet', undefined, inviter.accessToken)).data.verified, false)
})

test('platform: a super admin sends ETB to a user’s wallet with their password; audited and checked', async () => {
  const funder = await helpers.register()
  await buyPremium(funder.user.id, 70_000)
  const user = await helpers.register()
  const before = await platform()

  const res = await transfer(user.user.id, { amountSantim: 10_000, reason: 'Contest winner', confirmToken: await passwordConfirm() })
  assert.equal(res.status, 201, JSON.stringify(res.data))
  assert.equal(res.data.platformBalanceSantim, before.balanceSantim - 10_000)
  const wallet = (await api.call('GET', '/wallet', undefined, user.accessToken)).data
  assert.deepEqual([wallet.balanceSantim, wallet.verified, wallet.entries[0].kind], [10_000, true, 'admin_transfer'])
  const after = await platform()
  assert.equal(before.adminTransfersSantim + 10_000, after.adminTransfersSantim)
  assert.equal(await prisma.auditLog.count({ where: { action: 'wallet.transfer', targetId: user.user.id } }), 1)

  assert.equal(errorCode(await transfer(user.user.id, { amountSantim: after.balanceSantim + 100, reason: 'Too much money', confirmToken: await passwordConfirm() })), 'PLATFORM_BALANCE_LOW')
  assert.equal(errorCode(await transfer(user.user.id, { amountSantim: 100, reason: 'No password' })), 'VALIDATION')
  assert.equal(errorCode(await transfer(user.user.id, { amountSantim: 100, reason: 'Stale token', confirmToken: 'x'.repeat(40) })), 'CONFIRM_AGAIN')
  assert.equal(errorCode(await transfer('11111111-1111-4111-8111-111111111111', { amountSantim: 100, reason: 'Nobody here', confirmToken: await passwordConfirm() })), 'USER_NOT_FOUND')
  assert.equal((await transfer(user.user.id, { amountSantim: 100, reason: 'Not an admin', confirmToken: 'x'.repeat(40) }, user.accessToken)).status, 403)
  assert.equal((await api.call('GET', '/admin/platform', undefined, user.accessToken)).status, 403)
})
