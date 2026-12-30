import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import type { Charge, ChargeRefused as Refused, Checkout, Verdict } from '../../../src/core/chapa/chapa'
import { ChapaService } from '../../../src/core/chapa/chapa.service'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { RecheckPaymentsJob } from '../../../src/modules/payments/jobs/recheck-payments.job'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode, newPhone } from '../../support/auth'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
let chapa: ChapaService

/** A fake Chapa: what it was asked, and what it answers. */
const fake = {
  configured: true,
  checkouts: [] as Checkout[],
  charges: [] as Charge[],
  charge: async (_: Charge) => {},
  verifies: 0,
  verdict: (): Verdict => ({ status: 'pending' }),
  checkoutFails: false,
}
// The app under test is the compiled one, so a refusal must be its own class to be recognised.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ChargeRefused } = require('../../../dist/core/chapa/chapa') as { ChargeRefused: typeof Refused }
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
  chapa = provider(api, 'core/chapa/chapa.service', ChapaService)
  Object.defineProperty(chapa, 'configured', { get: () => fake.configured })
  Object.defineProperty(chapa, 'mode', { get: () => 'test' })
  chapa.checkout = async (payment) => {
    if (fake.checkoutFails) throw new Error('Chapa is down')
    fake.checkouts.push(payment)
    return `https://checkout.chapa.co/checkout/payment/${payment.txRef}`
  }
  chapa.charge = async (payment) => {
    fake.charges.push(payment)
    await fake.charge(payment)
  }
  chapa.verify = async () => {
    fake.verifies++
    return fake.verdict()
  }
})
beforeEach(() => Object.assign(fake, { configured: true, checkouts: [], charges: [], charge: async () => {}, verifies: 0, verdict: () => ({ status: 'pending' }), checkoutFails: false }))
after(() => api.app.close())

const paid = (amountSantim = 42_000, extra: Partial<{ currency: string; mode: string }> = {}): Verdict => ({
  status: 'success',
  amountSantim,
  currency: extra.currency ?? 'ETB',
  mode: extra.mode ?? 'test',
  reference: 'APqDvYw1okk2',
})
const checkout = (token: string, plan = 'SIX_MONTHS') => api.call('POST', '/payments/checkout', { plan }, token)
const payment = (token: string, id: string) => api.call('GET', `/payments/${id}`, undefined, token)
const premium = (token: string) => api.call('GET', '/subscriptions/me', undefined, token).then((res) => res.data)
const webhook = (body: object, sign: (raw: string) => Record<string, string>) => {
  const raw = JSON.stringify(body)
  return api.call('POST', '/payments/chapa/webhook', raw, undefined, undefined, sign(raw))
}
const signed = (raw: string) => ({ 'x-chapa-signature': createHmac('sha256', 'test-webhook-secret').update(raw).digest('hex') })

test('checkout: the server’s price, the user’s email and phone, and Chapa’s payment page', async () => {
  const user = await helpers.register()
  const phone = newPhone()
  assert.equal((await api.call('PATCH', '/me', { phone }, user.accessToken)).status, 200)
  const res = await checkout(user.accessToken, 'ONE_YEAR')
  assert.equal(res.status, 201, JSON.stringify(res.data))
  assert.equal(res.data.checkoutUrl, `https://checkout.chapa.co/checkout/payment/${res.data.paymentId}`)
  assert.deepEqual(fake.checkouts, [{ txRef: res.data.paymentId, amountSantim: 70_000, phone: `0${phone.slice(4)}`, email: user.email, description: 'Premium for 12 months' }])
  const pending = (await payment(user.accessToken, res.data.paymentId)).data
  assert.deepEqual({ ...pending, createdAt: undefined }, { id: res.data.paymentId, plan: 'ONE_YEAR', amountEtb: 700, status: 'pending', createdAt: undefined, settledAt: null })

  assert.equal(errorCode(await checkout(user.accessToken, 'FOREVER')), 'VALIDATION')
  assert.equal(errorCode(await api.call('POST', '/payments/checkout', { plan: 'SIX_MONTHS', amount: 1 }, user.accessToken)), 'VALIDATION', 'the app can’t set a price')
  assert.equal(errorCode(await api.call('POST', '/payments/checkout', { plan: 'SIX_MONTHS' })), 'UNAUTHENTICATED')
})

test('checkout: Chapa down is 502 and the payment is closed; no key configured is 503; 5 an hour', async () => {
  const user = await helpers.register()
  fake.checkoutFails = true
  assert.equal(errorCode(await checkout(user.accessToken)), 'PAYMENT_PROVIDER_FAILED')
  assert.equal((await prisma.payment.findFirstOrThrow({ where: { userId: user.user.id } })).status, 'failed')
  fake.checkoutFails = false
  fake.configured = false
  assert.equal(errorCode(await checkout(user.accessToken)), 'PAYMENTS_UNAVAILABLE')
  fake.configured = true
  for (let i = 0; i < 4; i++) assert.equal((await checkout(user.accessToken)).status, 201)
  assert.equal(errorCode(await checkout(user.accessToken)), 'TOO_MANY_CHECKOUTS')
})

test('payment: confirmed by Chapa when the app asks; Premium starts once, however often it asks', async () => {
  const user = await helpers.register()
  const { paymentId } = (await checkout(user.accessToken)).data
  assert.equal((await payment(user.accessToken, paymentId)).data.status, 'pending')
  fake.verdict = () => paid()
  const done = (await payment(user.accessToken, paymentId)).data
  assert.equal(done.status, 'paid')
  assert.ok(done.settledAt)
  const status = await premium(user.accessToken)
  assert.equal(status.premium, true)
  assert.equal(status.periods.length, 1)

  const asked = fake.verifies
  await Promise.all([payment(user.accessToken, paymentId), payment(user.accessToken, paymentId)])
  assert.equal(fake.verifies, asked, 'a settled payment isn’t asked about again')
  assert.equal((await premium(user.accessToken)).periods.length, 1)
})

test('payment: a different amount, currency or mode is refused; no Premium', async () => {
  for (const verdict of [paid(100), paid(42_000, { currency: 'USD' }), paid(42_000, { mode: 'live' })]) {
    const user = await helpers.register()
    const { paymentId } = (await checkout(user.accessToken)).data
    fake.verdict = () => verdict
    assert.equal((await payment(user.accessToken, paymentId)).data.status, 'failed', JSON.stringify(verdict))
    assert.equal((await premium(user.accessToken)).premium, false)
  }
})

test('payment: only your own', async () => {
  const owner = await helpers.register()
  const other = await helpers.register()
  const { paymentId } = (await checkout(owner.accessToken)).data
  assert.equal(errorCode(await payment(other.accessToken, paymentId)), 'PAYMENT_NOT_FOUND')
  assert.equal(errorCode(await payment(other.accessToken, randomUUID())), 'PAYMENT_NOT_FOUND')
})

test('webhook: signed by Chapa → confirmed with Chapa (never trusted alone); repeats and races add Premium once', async () => {
  const user = await helpers.register()
  const { paymentId } = (await checkout(user.accessToken)).data
  const event = { event: 'charge.success', status: 'success', tx_ref: paymentId, amount: '420.00', currency: 'ETB' }

  assert.equal(errorCode(await webhook(event, () => ({}))), 'INVALID_SIGNATURE')
  assert.equal(errorCode(await webhook(event, () => ({ 'x-chapa-signature': 'f'.repeat(64) }))), 'INVALID_SIGNATURE')
  assert.equal((await webhook(event, signed)).status, 200)
  assert.equal((await payment(user.accessToken, paymentId)).data.status, 'pending', 'the webhook said success, Chapa didn’t: nothing given')

  fake.verdict = () => paid()
  const results = await Promise.all([webhook(event, signed), webhook(event, signed), payment(user.accessToken, paymentId)])
  assert.deepEqual(results.map((res) => res.status), [200, 200, 200])
  assert.equal((await payment(user.accessToken, paymentId)).data.status, 'paid')
  assert.equal((await premium(user.accessToken)).periods.length, 1)

  const secretSigned = () => ({ 'chapa-signature': createHmac('sha256', 'test-webhook-secret').update('test-webhook-secret').digest('hex') })
  assert.equal((await webhook({ event: 'payout.success', reference: 'x' }, secretSigned)).status, 200, 'other events are acknowledged')
})

test('recheck: payments nobody asked about are confirmed; unpaid after 24 hours they close', async () => {
  const user = await helpers.register()
  const forgotten = (await checkout(user.accessToken)).data.paymentId
  const abandoned = (await checkout(user.accessToken)).data.paymentId
  await prisma.payment.update({ where: { id: forgotten }, data: { createdAt: new Date(Date.now() - 5 * 60_000) } })
  await prisma.payment.update({ where: { id: abandoned }, data: { createdAt: new Date(Date.now() - 25 * 3_600_000) } })
  fake.verdict = () => paid()
  await prisma.payment.updateMany({ where: { status: 'pending', id: { notIn: [forgotten, abandoned] } }, data: { status: 'failed' } })
  const job = provider(api, 'modules/payments/jobs/recheck-payments.job', RecheckPaymentsJob)

  const verify = chapa.verify
  chapa.verify = async (txRef) => (txRef === abandoned ? { status: 'pending' } : paid())
  await job.run().finally(() => (chapa.verify = verify))
  const [a, b] = await Promise.all([prisma.payment.findUniqueOrThrow({ where: { id: forgotten } }), prisma.payment.findUniqueOrThrow({ where: { id: abandoned } })])
  assert.deepEqual([a.status, b.status], ['paid', 'failed'])
  assert.equal((await premium(user.accessToken)).premium, true)
})

const pay = (token: string, body: Record<string, unknown> = {}) =>
  api.call('POST', '/payments/pay', { plan: 'SIX_MONTHS', method: 'telebirr', phone: '0911223344', requestKey: randomUUID(), ...body }, token)

test('pay in the app: a prompt to the phone at the server’s price; paid only when Chapa confirms; the same request never charges twice', async () => {
  const user = await helpers.register()
  const requestKey = randomUUID()
  const together = await Promise.all([pay(user.accessToken, { requestKey }), pay(user.accessToken, { requestKey }), pay(user.accessToken, { requestKey })])
  assert.ok(together.every((res) => res.status === 201), JSON.stringify(together.map((res) => res.data)))
  const ids = new Set(together.map((res) => res.data.id))
  assert.equal(ids.size, 1, 'one payment')
  const id = [...ids][0]
  assert.deepEqual(fake.charges, [{ txRef: id, amountSantim: 42_000, method: 'telebirr', phone: '0911223344', email: user.email }], 'one prompt')
  assert.deepEqual([together[0].data.status, together[0].data.amountEtb], ['pending', 420])

  assert.equal(errorCode(await pay(user.accessToken)), 'PAYMENT_IN_PROGRESS', 'no second prompt while one waits')
  assert.equal((await api.call('GET', '/payments/open', undefined, user.accessToken)).data.payment.id, id, 'a reopened app finds it')
  assert.equal((await payment(user.accessToken, id)).data.status, 'pending', 'not paid until Chapa says so')
  fake.verdict = () => paid()
  assert.equal((await payment(user.accessToken, id)).data.status, 'paid')
  assert.equal((await premium(user.accessToken)).premium, true)
  assert.equal((await pay(user.accessToken, { requestKey })).data.status, 'paid', 'asked again later: the same payment')
  assert.equal(fake.charges.length, 1)
  assert.equal((await api.call('GET', '/payments/open', undefined, user.accessToken)).data.payment, null)
})

test('pay in the app: a refused number fails at once; an unknown answer stays pending for Chapa to decide; numbers must fit the wallet', async () => {
  const user = await helpers.register()
  fake.charge = async () => {
    throw new ChargeRefused('Invalid number')
  }
  assert.equal(errorCode(await pay(user.accessToken)), 'PAYMENT_REFUSED')
  assert.equal((await prisma.payment.findFirstOrThrow({ where: { userId: user.user.id } })).status, 'failed')

  fake.charge = async () => {
    throw new Error('timeout')
  }
  const unknown = await pay(user.accessToken, { method: 'mpesa', phone: '0711223344' })
  assert.deepEqual([unknown.status, unknown.data.status], [201, 'pending'], 'maybe sent: never failed on a guess')

  for (const body of [{ method: 'mpesa', phone: '0911223344' }, { method: 'cbebirr', phone: '0711223344' }, { method: 'ebirr' }, { requestKey: 'x' }, { amount: 1 }]) {
    assert.equal(errorCode(await pay(user.accessToken, body)), 'VALIDATION', JSON.stringify(body))
  }
  fake.configured = false
  assert.equal(errorCode(await pay(user.accessToken)), 'PAYMENTS_UNAVAILABLE')
})
