import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { PremiumPlan } from '@prisma/client'
import { ChapaService } from '../../../src/core/chapa/chapa.service'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { PaymentsService } from '../../../src/modules/payments/services/payments.service'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'
import { waitFor } from '../../support/wait'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
let payments: PaymentsService
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
  payments = provider(api, 'modules/payments/services/payments.service', PaymentsService)
  // Chapa confirms every payment for the amount the server asked, as it would after a real payment.
  const chapa = provider(api, 'core/chapa/chapa.service', ChapaService)
  Object.defineProperty(chapa, 'mode', { get: () => 'test' })
  chapa.verify = async (txRef) => {
    const { amountSantim } = await prisma.payment.findUniqueOrThrow({ where: { id: txRef } })
    return { status: 'success', amountSantim, currency: 'ETB', reference: `ref-${txRef.slice(0, 8)}`, mode: 'test' }
  }
})
after(() => api.app.close())

const invite = (token: string) => api.call('GET', '/rewards/invite', undefined, token)
const claim = (token: string, code: string) => api.call('POST', '/rewards/invitation', { code }, token)
const wallet = async (token: string) => (await api.call('GET', '/wallet', undefined, token)).data

/** A Premium purchase confirmed by Chapa, through the real payment flow. */
async function buyPremium(userId: string, plan: PremiumPlan = 'SIX_MONTHS') {
  const payment = await prisma.payment.create({ data: { userId, plan, amountSantim: plan === 'SIX_MONTHS' ? 42_000 : 70_000 } })
  await payments.confirm(payment.id)
}
const rewardsFor = (userId: string) => prisma.walletEntry.count({ where: { userId } })
/** A Premium user, so they get a code to share. */
async function premiumUser() {
  const user = await helpers.register()
  await prisma.premiumPeriod.create({ data: { userId: user.user.id, startsAt: new Date(), endsAt: new Date(Date.now() + 30 * 86_400_000), source: `test:${user.user.id}` } })
  return user
}

test('rewards: only Premium users get an invite code to share', async () => {
  const free = await helpers.register()
  const res = await invite(free.accessToken)
  assert.equal(res.status, 403)
  assert.equal(errorCode(res), 'PREMIUM_REQUIRED')
  assert.equal(await prisma.inviteCode.count({ where: { userId: free.user.id } }), 0)
})

test('rewards: an invited friend buying Premium earns the inviter ETB 50, once, with a notification', async () => {
  const inviter = await premiumUser()
  const { data } = await invite(inviter.accessToken)
  assert.match(data.code, /^M\d{6}$/)
  assert.deepEqual(data, { code: data.code, rewardSantim: 5_000, invited: 0, rewarded: 0 })
  assert.equal((await invite(inviter.accessToken)).data.code, data.code, 'the code stays the same')

  const friend = await helpers.register()
  assert.equal((await claim(friend.accessToken, ` ${data.code.toLowerCase()} `)).status, 204)
  assert.equal(errorCode(await claim(friend.accessToken, data.code)), 'ALREADY_INVITED')
  assert.equal((await wallet(inviter.accessToken)).balanceSantim, 0, 'nothing until the friend buys Premium')

  await buyPremium(friend.user.id, 'ONE_YEAR')
  await waitFor(async () => (await rewardsFor(inviter.user.id)) === 1)
  const { balanceSantim, verified, entries } = await wallet(inviter.accessToken)
  assert.equal(balanceSantim, 5_000)
  assert.equal(verified, true, 'a real invite reward checks out')
  assert.deepEqual(entries.map((entry: { kind: string; amountSantim: number }) => [entry.kind, entry.amountSantim]), [['invite_reward', 5_000]])
  await waitFor(async () => Boolean(await prisma.notification.findFirst({ where: { userId: inviter.user.id, type: 'reward' } })))
  assert.deepEqual((await invite(inviter.accessToken)).data.rewarded, 1)

  await buyPremium(friend.user.id)
  await new Promise((resolve) => setTimeout(resolve, 1_500))
  assert.equal(await rewardsFor(inviter.user.id), 1, 'renewals don’t pay again')
  assert.equal((await wallet(friend.accessToken)).balanceSantim, 0, 'the buyer earns nothing')
})

test('rewards: a purchase by someone nobody invited pays no one', async () => {
  const buyer = await helpers.register()
  await buyPremium(buyer.user.id)
  await new Promise((resolve) => setTimeout(resolve, 1_500))
  assert.equal(await prisma.walletEntry.count({ where: { source: `invite:${buyer.user.id}` } }), 0)
})

test('rewards: codes are entered soon after joining, before buying Premium, never your own', async () => {
  const inviter = await premiumUser()
  const { code } = (await invite(inviter.accessToken)).data
  assert.equal(errorCode(await claim(inviter.accessToken, code)), 'OWN_INVITE')
  const unused = code === 'M000000' ? 'M000001' : 'M000000'
  assert.equal(errorCode(await claim(inviter.accessToken, unused)), 'INVITE_NOT_FOUND')
  for (const bad of ['ABCDEFG', 'M12345', 'M1234567', 'N482915']) assert.equal(errorCode(await claim(inviter.accessToken, bad)), 'VALIDATION', bad)

  const veteran = await helpers.register()
  await prisma.user.update({ where: { id: veteran.user.id }, data: { createdAt: new Date(Date.now() - 8 * 86_400_000) } })
  assert.equal(errorCode(await claim(veteran.accessToken, code)), 'INVITE_TOO_LATE')

  const subscriber = await helpers.register()
  await buyPremium(subscriber.user.id)
  assert.equal(errorCode(await claim(subscriber.accessToken, code)), 'INVITE_TOO_LATE')
  assert.equal((await invite(inviter.accessToken)).data.invited, 0)

  assert.equal(errorCode(await api.call('GET', '/rewards/invite')), 'UNAUTHENTICATED')
  assert.equal(errorCode(await api.call('GET', '/wallet')), 'UNAUTHENTICATED')
})
