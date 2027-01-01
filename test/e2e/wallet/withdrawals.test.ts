import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import type { Payout, PayoutRefused as Refused, PayoutStatus } from '../../../src/core/chapa/chapa'
import { ChapaService } from '../../../src/core/chapa/chapa.service'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { WithdrawalsService } from '../../../src/modules/wallet/services/withdrawals.service'
import { adminHelpers } from '../../support/admin'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'
import { waitFor } from '../../support/wait'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
let withdrawals: WithdrawalsService
// The app under test is the compiled one, so a refusal must be its own class to be recognised.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PayoutRefused } = require('../../../dist/core/chapa/chapa') as { PayoutRefused: typeof Refused }

/** A fake Chapa: what it was sent, and what it answers. */
const fake = { enabled: true, sent: [] as Payout[], transfer: async (_: Payout) => {}, status: (): PayoutStatus => 'unknown', charge: undefined as number | undefined }
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
  withdrawals = provider(api, 'modules/wallet/services/withdrawals.service', WithdrawalsService)
  const chapa = provider(api, 'core/chapa/chapa.service', ChapaService)
  Object.defineProperty(chapa, 'payoutsEnabled', { get: () => fake.enabled })
  Object.defineProperty(chapa, 'configured', { get: () => true })
  chapa.banks = async () => [
    { code: 855, name: 'telebirr', mobileMoney: true, accountLength: 10 },
    { code: 946, name: 'Commercial Bank of Ethiopia (CBE)', mobileMoney: false, accountLength: 13 },
    { code: 656, name: 'Awash Bank', mobileMoney: false, accountLength: 14 },
    { code: 347, name: 'Bank of Abyssinia', mobileMoney: false, accountLength: 8 },
    { code: 214, name: 'Dashen Bank', mobileMoney: false, accountLength: 13 },
    { code: 657, name: 'Awash Birr', mobileMoney: true, accountLength: 10 },
    { code: 128, name: 'CBEBirr', mobileMoney: true, accountLength: 10 },
    { code: 701, name: 'M-Pesa', mobileMoney: true, accountLength: 10 },
  ]
  chapa.transfer = async (payout) => {
    fake.sent.push(payout)
    await fake.transfer(payout)
  }
  chapa.verifyTransfer = async () => ({ status: fake.status(), chargeSantim: fake.charge })
})
beforeEach(() => {
  fake.enabled = true
  fake.transfer = async () => {}
  fake.status = () => 'unknown'
  fake.charge = undefined
})
after(() => api.app.close())

const toTelebirr = (fields: Record<string, unknown> = {}) => ({ amountSantim: 5_000, bankCode: 855, accountNumber: '0911223344', accountName: 'Abebe Kebede', ...fields })

/** A user with `santim` in their wallet and a fresh PIN confirmation. */
async function walletUser(santim = 10_000) {
  const user = await helpers.register()
  // Earned the real way: a friend this user invited bought Premium.
  const friendId = randomUUID()
  await prisma.invitation.create({ data: { invitedId: friendId, inviterId: user.user.id, rewardedAt: new Date(), rewardSantim: santim } })
  await prisma.walletEntry.create({ data: { userId: user.user.id, amountSantim: santim, kind: 'invite_reward', source: `invite:${friendId}` } })
  await prisma.platformEntry.create({ data: { kind: 'invite_reward', amountSantim: -santim, source: `invite:${friendId}`, userId: user.user.id } })
  const { confirmToken } = (await api.call('POST', '/auth/confirm', { pin: user.pin }, user.accessToken)).data
  const withdraw = (body: Record<string, unknown>) => api.call('POST', '/wallet/withdrawals', { confirmToken, ...body }, user.accessToken)
  const balance = async () => (await api.call('GET', '/wallet', undefined, user.accessToken)).data.balanceSantim
  return { ...user, withdraw, balance }
}
const statusOf = async (id: string) => (await prisma.withdrawal.findUniqueOrThrow({ where: { id } })).status
/** Chapa queued it (the fake records the payout before the status moves on). */
const sentOnce = async (id: string) => waitFor(async () => (await statusOf(id)) === 'sent')
/** Lets the recheck look at it: it only asks about payouts older than a minute. */
const age = (id: string, minutes: number) => prisma.withdrawal.update({ where: { id }, data: { createdAt: new Date(Date.now() - minutes * 60_000) } })

test('withdrawals: the money is held at once, sent once, and paid when Chapa confirms', async () => {
  const user = await walletUser()
  const res = await user.withdraw(toTelebirr())
  assert.equal(res.status, 201)
  assert.deepEqual({ ...res.data, id: undefined, createdAt: undefined }, { id: undefined, createdAt: undefined, amountSantim: 5_000, bankName: 'telebirr', account: '••3344', status: 'processing', settledAt: null })
  assert.equal(await user.balance(), 5_000, 'held while it is sent')

  await sentOnce(res.data.id)
  assert.deepEqual(fake.sent.filter((p) => p.reference === res.data.id).map((p) => [p.amountSantim, p.bankCode, p.accountNumber]), [[5_000, 855, '0911223344']])
  await withdrawals.send({ id: res.data.id })
  assert.equal(fake.sent.filter((p) => p.reference === res.data.id).length, 1, 'a repeated job never sends twice')

  await age(res.data.id, 5)
  fake.status = () => 'success'
  fake.charge = 250
  await withdrawals.recheck(res.data.id)
  assert.equal(await statusOf(res.data.id), 'paid')
  assert.equal(await user.balance(), 5_000)
  const fee = await prisma.platformEntry.findUnique({ where: { source: `payout-fee:${res.data.id}` } })
  assert.deepEqual([fee?.kind, fee?.amountSantim], ['payout_fee', -250], 'Chapa’s fee comes from the platform, not the user')
  await waitFor(async () => Boolean(await prisma.notification.findFirst({ where: { userId: user.user.id, type: 'withdrawal', title: 'Withdrawal sent' } })))
  assert.equal((await api.call('GET', '/wallet/withdrawals', undefined, user.accessToken)).data.items[0].status, 'paid')
})

test('withdrawals: the same request sent again (lost answer, double tap) makes one withdrawal and takes the money once', async () => {
  const user = await walletUser()
  const requestKey = randomUUID()
  const together = await Promise.all([user.withdraw(toTelebirr({ requestKey })), user.withdraw(toTelebirr({ requestKey })), user.withdraw(toTelebirr({ requestKey }))])
  const ids = new Set(together.map((res) => res.data.id))
  assert.equal(ids.size, 1, JSON.stringify(together.map((res) => res.data)))
  assert.ok(together.every((res) => res.status === 201))
  const later = await user.withdraw(toTelebirr({ requestKey }))
  assert.equal(later.data.id, [...ids][0], 'asked again later: the same one')
  assert.equal(await user.balance(), 5_000, 'held once')
  assert.equal(await prisma.withdrawal.count({ where: { userId: user.user.id } }), 1)
  assert.equal(errorCode(await user.withdraw(toTelebirr({ requestKey: randomUUID() }))), 'WITHDRAWAL_IN_PROGRESS', 'a new request waits for the open one')

  const id = [...ids][0]
  const one = await api.call('GET', `/wallet/withdrawals/${id}`, undefined, user.accessToken)
  assert.deepEqual([one.status, one.data.id, one.data.status], [200, id, 'processing'])
  const stranger = await helpers.register()
  assert.equal(errorCode(await api.call('GET', `/wallet/withdrawals/${id}`, undefined, stranger.accessToken)), 'NOT_FOUND', 'only the owner sees it')
  assert.equal(errorCode(await user.withdraw(toTelebirr({ requestKey: 'not-a-uuid' }))), 'VALIDATION')
})

test('withdrawals: only telebirr, CBE and Awash, in that order; the holder is the user unless named', async () => {
  const user = await walletUser()
  const banks = (await api.call('GET', '/wallet/banks', undefined, user.accessToken)).data.items.map((bank: { name: string }) => bank.name)
  assert.deepEqual(banks, ['telebirr', 'Commercial Bank of Ethiopia (CBE)', 'Awash Bank'])
  assert.equal(errorCode(await user.withdraw(toTelebirr({ bankCode: 214, accountNumber: '1234567890123' }))), 'VALIDATION', 'Dashen is not offered')
  assert.equal(errorCode(await user.withdraw(toTelebirr({ bankCode: 347, accountNumber: '12345678' }))), 'VALIDATION', 'Abyssinia is not offered')
  assert.equal(errorCode(await user.withdraw(toTelebirr({ bankCode: 128, accountNumber: '0911223344' }))), 'VALIDATION', 'CBE Birr is not offered')
  const { accountName: _, ...noName } = toTelebirr()
  const res = await user.withdraw(noName)
  assert.equal(res.status, 201, JSON.stringify(res.data))
  const row = await prisma.withdrawal.findUniqueOrThrow({ where: { id: res.data.id } })
  assert.equal(row.accountName, 'Abebe Kebede', 'the user’s own name')
})

test('withdrawals: a refusal or a verified failure puts the money back; no answer goes to review, never refunded on a guess', async () => {
  const refused = await walletUser()
  fake.transfer = async () => {
    throw new PayoutRefused('Invalid account')
  }
  const first = (await refused.withdraw(toTelebirr())).data
  await waitFor(async () => (await statusOf(first.id)) === 'failed')
  assert.equal(await refused.balance(), 10_000)
  await waitFor(async () => Boolean(await prisma.notification.findFirst({ where: { userId: refused.user.id, title: 'Withdrawal failed' } })))

  const lost = await walletUser()
  fake.transfer = async () => {
    throw new Error('socket hang up')
  }
  const second = (await lost.withdraw(toTelebirr())).data
  await waitFor(async () => (await statusOf(second.id)) === 'sending')
  await age(second.id, 60)
  await withdrawals.recheck(second.id)
  assert.equal(await statusOf(second.id), 'sending', 'unknown is not a failure')
  await age(second.id, 73 * 60)
  await withdrawals.recheck(second.id)
  assert.equal(await statusOf(second.id), 'review')
  assert.equal(await lost.balance(), 5_000, 'held until someone knows')

  fake.transfer = async () => {}
  const failed = await walletUser()
  const third = (await failed.withdraw(toTelebirr())).data
  await sentOnce(third.id)
  await age(third.id, 5)
  fake.status = () => 'failed'
  await Promise.all([withdrawals.recheck(third.id), withdrawals.recheck(third.id)])
  assert.equal(await failed.balance(), 10_000, 'refunded once')
})

test('withdrawals: limits, PIN, balance, one at a time, valid accounts only', async () => {
  const user = await walletUser(20_000)
  assert.equal(errorCode(await user.withdraw(toTelebirr({ amountSantim: 4_999 }))), 'VALIDATION')
  assert.equal(errorCode(await user.withdraw(toTelebirr({ amountSantim: 30_000 }))), 'INSUFFICIENT_BALANCE')
  assert.equal(errorCode(await user.withdraw(toTelebirr({ bankCode: 1 }))), 'VALIDATION')
  assert.equal(errorCode(await user.withdraw(toTelebirr({ accountNumber: '091122334' }))), 'VALIDATION')
  assert.equal(errorCode(await user.withdraw(toTelebirr({ confirmToken: 'x'.repeat(40) }))), 'CONFIRM_AGAIN')

  const first = (await user.withdraw(toTelebirr())).data
  assert.equal(errorCode(await user.withdraw(toTelebirr())), 'WITHDRAWAL_IN_PROGRESS')
  await Promise.all([user.withdraw(toTelebirr()), user.withdraw(toTelebirr())])
  assert.equal(await prisma.withdrawal.count({ where: { userId: user.user.id } }), 1, 'two at once still make one')
  await sentOnce(first.id)

  fake.enabled = false
  assert.equal(errorCode(await api.call('GET', '/wallet/banks', undefined, user.accessToken)), 'WITHDRAWALS_UNAVAILABLE')
  assert.equal(errorCode(await user.withdraw(toTelebirr())), 'WITHDRAWALS_UNAVAILABLE')
  fake.enabled = true
  assert.deepEqual((await api.call('GET', '/wallet/banks', undefined, user.accessToken)).data.items[0], { code: 855, name: 'telebirr', mobileMoney: true, accountLength: 10 })
  assert.equal(errorCode(await api.call('POST', '/wallet/withdrawals', toTelebirr())), 'UNAUTHENTICATED')
})

test('admin withdrawals: a payout under review is settled by a super admin, once, audited', async () => {
  const admins = adminHelpers(api, prisma, helpers)
  const admin = await admins.adminSignIn((await admins.createAdmin()).email)
  const call = (method: string, path: string, body?: unknown) => admins.call(method, `/admin/withdrawals${path}`, body, admin.accessToken)
  const user = await walletUser()
  fake.transfer = async () => {
    throw new Error('timeout')
  }
  const { id } = (await user.withdraw(toTelebirr())).data
  await waitFor(async () => (await statusOf(id)) === 'sending')
  await age(id, 73 * 60)
  await withdrawals.recheck(id)

  const listed = (await call('GET', '?status=review')).data.items
  assert.ok(listed.some((item: { id: string; accountNumber: string }) => item.id === id && item.accountNumber === '0911223344'))
  const resolved = await call('POST', `/${id}/resolve`, { outcome: 'failed', reason: 'Not in the Chapa dashboard' })
  assert.equal(resolved.status, 200)
  assert.equal(await user.balance(), 10_000, 'refunded')
  assert.ok(await prisma.auditLog.findFirst({ where: { action: 'withdrawals.resolve', targetId: id, actorId: admin.user.id } }))
  assert.equal(errorCode(await call('POST', `/${id}/resolve`, { outcome: 'paid', reason: 'Changed my mind' })), 'WITHDRAWAL_SETTLED')
  assert.equal(errorCode(await call('POST', `/${randomUUID()}/resolve`, { outcome: 'paid', reason: 'Nothing here' })), 'NOT_FOUND')
  assert.equal(errorCode(await api.call('GET', '/admin/withdrawals', undefined, user.accessToken)), 'FORBIDDEN')
})

test('withdrawals: Chapa’s signed payout webhook makes the server ask at once; its claim alone settles nothing', async () => {
  const user = await walletUser()
  const { id } = (await user.withdraw(toTelebirr())).data
  await sentOnce(id)
  await age(id, 5)
  const webhook = async (event: string) => {
    const body = JSON.stringify({ event, type: 'Payout', reference: id, status: event.split('.')[1] })
    const signature = createHmac('sha256', 'test-webhook-secret').update(body).digest('hex')
    return api.call('POST', '/payments/chapa/webhook', JSON.parse(body), undefined, undefined, { 'x-chapa-signature': signature })
  }
  assert.equal((await webhook('payout.failed/cancelled')).status, 200)
  await new Promise((resolve) => setTimeout(resolve, 1_500))
  assert.equal(await statusOf(id), 'sent', 'Chapa’s verify still says unknown, so nothing changes')

  fake.status = () => 'success'
  await webhook('payout.success')
  await waitFor(async () => (await statusOf(id)) === 'paid')
})

test('withdrawals: a worker that dies while sending never causes a second payout; Chapa’s answer settles it', async () => {
  const user = await walletUser()
  // The call to Chapa never returns: the worker died mid-send, so the job's lease runs out and it is run again.
  let hangUp: (error: Error) => void = () => {}
  fake.transfer = () => new Promise((_, reject) => (hangUp = reject))
  const { id } = (await user.withdraw(toTelebirr())).data
  await waitFor(async () => fake.sent.some((p) => p.reference === id))
  assert.equal(await statusOf(id), 'sending')
  await withdrawals.send({ id })
  assert.equal(fake.sent.filter((p) => p.reference === id).length, 1, 'the repeated job finds it claimed and sends nothing')
  assert.equal(await user.balance(), 5_000, 'still held: an unknown outcome is never refunded')

  await age(id, 5)
  fake.status = () => 'success'
  await withdrawals.recheck(id)
  assert.equal(await statusOf(id), 'paid')
  hangUp(new Error('socket hang up')) // the stuck call ends; an unknown outcome changes nothing
  await new Promise((resolve) => setTimeout(resolve, 100))
  assert.equal(await statusOf(id), 'paid')
})

test('wallet: a balance that doesn’t match its rewards is held, shown unverified, and can’t be withdrawn', async () => {
  const user = await walletUser(10_000)
  const wallet = async () => (await api.call('GET', '/wallet', undefined, user.accessToken)).data
  assert.equal((await wallet()).verified, true)

  // Money with no reward behind it, as if written straight into the database.
  await prisma.walletEntry.create({ data: { userId: user.user.id, amountSantim: 100_000, kind: 'invite_reward', source: `invite:${randomUUID()}` } })
  const held = await wallet()
  assert.deepEqual([held.verified, held.balanceSantim], [false, 110_000])
  const res = await user.withdraw(toTelebirr())
  assert.equal(res.status, 409)
  assert.equal(errorCode(res), 'WALLET_UNDER_REVIEW')
  assert.equal(await prisma.withdrawal.count({ where: { userId: user.user.id } }), 0, 'no money left')
  assert.equal(await prisma.auditLog.count({ where: { action: 'wallet.held', targetId: user.user.id } }), 1)
})

test('wallet: a reward amount changed after it was paid is caught', async () => {
  const user = await walletUser(5_000)
  await prisma.walletEntry.updateMany({ where: { userId: user.user.id, kind: 'invite_reward' }, data: { amountSantim: 50_000 } })
  assert.equal((await api.call('GET', '/wallet', undefined, user.accessToken)).data.verified, false)
  assert.equal(errorCode(await user.withdraw(toTelebirr())), 'WALLET_UNDER_REVIEW')
})

test('wallet: money held for a withdrawal must match the withdrawal', async () => {
  const user = await walletUser(10_000)
  const res = await user.withdraw(toTelebirr())
  assert.equal(res.status, 201)
  await prisma.walletEntry.updateMany({ where: { source: `withdrawal:${res.data.id}` }, data: { amountSantim: -1 } })
  assert.equal((await api.call('GET', '/wallet', undefined, user.accessToken)).data.verified, false)
})

test('withdrawals turned off: no new ones, but one already made still finishes, and a failed one comes back', async () => {
  const admins = adminHelpers(api, prisma, helpers)
  const admin = await admins.adminSignIn((await admins.createAdmin()).email)
  const turn = async (on: boolean) => assert.equal((await admins.call('PATCH', '/admin/settings', { withdrawalsEnabled: on }, admin.accessToken)).status, 200)
  const user = await walletUser()
  const requestKey = randomUUID()
  const { id } = (await user.withdraw(toTelebirr({ requestKey }))).data
  await sentOnce(id)
  const other = await walletUser()
  await turn(false)
  try {
    assert.equal(errorCode(await other.withdraw(toTelebirr())), 'WITHDRAWALS_UNAVAILABLE')
    assert.equal(await other.balance(), 10_000, 'nothing is taken')
    assert.equal((await user.withdraw(toTelebirr({ requestKey }))).data.id, id, 'a lost answer still finds its withdrawal')
    assert.equal((await api.call('GET', `/wallet/withdrawals/${id}`, undefined, user.accessToken)).data.status, 'processing')
    await age(id, 5)
    fake.status = () => 'failed'
    await withdrawals.recheck(id)
    assert.equal(await statusOf(id), 'failed')
    assert.equal(await user.balance(), 10_000, 'the money is back')
  } finally {
    await turn(true)
  }
  assert.equal((await other.withdraw(toTelebirr())).status, 201, 'on again')
})
