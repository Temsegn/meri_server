import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { test } from 'node:test'
import { ChargeRefused, chapaClient, PayoutRefused, signedByChapa } from '../../../src/core/chapa/chapa'

const KEY = 'CHASECK_TEST-secret-value'
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const answering = (res: () => Response) => {
  const calls: { url: string; init: RequestInit }[] = []
  const request = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return res()
  }) as typeof fetch
  return { calls, request }
}

test('chapa checkout: posts the payment with the key in the header; returns the payment page', async () => {
  const { calls, request } = answering(() => json(200, { message: 'Hosted Link', status: 'success', data: { checkout_url: 'https://checkout.chapa.co/checkout/payment/abc' } }))
  const url = await chapaClient(KEY, request).checkout({ txRef: 'ref-1', amountSantim: 38_000, phone: '0911223344', description: 'Premium for 6 months' })
  assert.equal(url, 'https://checkout.chapa.co/checkout/payment/abc')
  assert.equal(calls[0].url, 'https://api.chapa.co/v1/transaction/initialize')
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, `Bearer ${KEY}`)
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
    amount: '380.00',
    currency: 'ETB',
    tx_ref: 'ref-1',
    phone_number: '0911223344',
    customization: { title: 'Meri Premium', description: 'Premium for 6 months' },
  })
})

test('chapa checkout: a refusal throws with Chapa’s message and never the key', async () => {
  const { request } = answering(() => json(400, { message: { phone_number: ['invalid'] }, status: 'failed', data: null }))
  await assert.rejects(chapaClient(KEY, request).checkout({ txRef: 'r', amountSantim: 100, description: 'd' }), (error: Error) => {
    assert.match(error.message, /^Chapa refused the checkout \(HTTP 400\).*phone_number/)
    assert.doesNotMatch(error.message, /secret-value/)
    return true
  })
})

test('chapa verify: success with amount in santim; not found is pending; failures are failed; outages throw', async () => {
  const verdict = (res: Response) => chapaClient(KEY, answering(() => res).request).verify('ref-1')
  const paid = { status: 'success', amount: '380.00', currency: 'ETB', mode: 'test', reference: 'APqDvYw1okk2', tx_ref: 'ref-1' }
  assert.deepEqual(await verdict(json(200, { status: 'success', data: paid })), { status: 'success', amountSantim: 38_000, currency: 'ETB', mode: 'test', reference: 'APqDvYw1okk2' })
  assert.deepEqual(await verdict(json(404, { message: 'Invalid transaction or Transaction not found', status: 'failed', data: null })), { status: 'pending' })
  assert.deepEqual(await verdict(json(200, { status: 'success', data: { ...paid, status: 'pending' } })), { status: 'pending' })
  assert.equal((await verdict(json(200, { status: 'success', data: { ...paid, status: 'failed/cancelled' } }))).status, 'failed')
  await assert.rejects(verdict(new Response('down', { status: 502 })), /^Error: Chapa couldn't verify/)
})

test('chapa webhook signature: the body signed with either secret, or the secret signed with itself; nothing else', () => {
  const body = Buffer.from('{"event":"charge.success","tx_ref":"ref-1"}')
  const hmac = (secret: string, data: string | Buffer) => createHmac('sha256', secret).update(data).digest('hex')
  const secrets = ['webhook-hash', KEY]
  assert.equal(signedByChapa(body, { 'x-chapa-signature': hmac('webhook-hash', body) }, secrets), true)
  assert.equal(signedByChapa(body, { 'x-chapa-signature': hmac(KEY, body) }, secrets), true)
  assert.equal(signedByChapa(body, { 'chapa-signature': hmac('webhook-hash', 'webhook-hash') }, secrets), true)
  assert.equal(signedByChapa(body, { 'x-chapa-signature': hmac('someone-else', body) }, secrets), false)
  assert.equal(signedByChapa(Buffer.from('{"tampered":true}'), { 'x-chapa-signature': hmac('webhook-hash', body) }, secrets), false)
  assert.equal(signedByChapa(body, {}, secrets), false)
  assert.equal(signedByChapa(body, { 'x-chapa-signature': hmac('webhook-hash', body) }, []), false)
})

const payout = { reference: 'w-1', amountSantim: 5_000, bankCode: 855, accountNumber: '0911223344', accountName: 'Abebe Kebede' }

test('chapa transfer: sends the payout in birr; a clear refusal is PayoutRefused, anything else stays unknown', async () => {
  const { request, calls } = answering(() => Response.json({ status: 'success', data: 'w-1' }))
  await chapaClient(KEY, request).transfer(payout)
  assert.equal(calls[0].url, 'https://api.chapa.co/v1/transfers')
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), { account_name: 'Abebe Kebede', account_number: '0911223344', amount: '50.00', currency: 'ETB', reference: 'w-1', bank_code: 855 })

  const send = (res: Response) => chapaClient(KEY, answering(() => res).request).transfer(payout)
  await assert.rejects(send(Response.json({ status: 'failed', message: 'Invalid account' }, { status: 400 })), PayoutRefused)
  for (const res of [new Response('', { status: 502 }), Response.json({}, { status: 429 }), Response.json({ status: 'odd' })]) {
    await assert.rejects(send(res), (error: Error) => !(error instanceof PayoutRefused))
  }
})

test('chapa verify transfer: success and failure as Chapa says; anything unclear is unknown', async () => {
  const status = async (res: Response) => (await chapaClient(KEY, answering(() => res).request).verifyTransfer('w-1')).status
  assert.equal(await status(Response.json({ data: { status: 'success' } })), 'success')
  assert.equal(await status(Response.json({ data: [{ status: 'failed/cancelled' }] })), 'failed')
  assert.equal(await status(Response.json({ data: [null] })), 'unknown')
  assert.equal(await status(Response.json({ data: { status: 'pending' } })), 'unknown')
  assert.equal(await status(new Response('', { status: 500 })), 'unknown')
})

test('chapa fees: read from verify answers in santim; absent or odd values are no fee', async () => {
  const payment = (data: object) => chapaClient(KEY, answering(() => Response.json({ status: 'success', data })).request).verify('ref-1')
  const paid = { status: 'success', amount: '420.00', currency: 'ETB', mode: 'test', tx_ref: 'ref-1' }
  assert.equal(((await payment({ ...paid, charge: '14.70' })) as { chargeSantim?: number }).chargeSantim, 1_470)
  assert.equal(((await payment({ ...paid, charge: null })) as { chargeSantim?: number }).chargeSantim, undefined)
  const payout = (data: unknown) => chapaClient(KEY, answering(() => Response.json({ data })).request).verifyTransfer('w-1')
  assert.deepEqual(await payout({ status: 'success', charge: 5 }), { status: 'success', chargeSantim: 500 })
  assert.deepEqual(await payout([{ status: 'success', charge: 'n/a' }]), { status: 'success', chargeSantim: undefined })
})

test('chapa charge: a USSD prompt by form, the key only in the header; a clear refusal is ChargeRefused, anything else unknown', async () => {
  // As Chapa answers in test mode.
  const started = { message: 'Charge initiated', status: 'success', data: { auth_type: 'ussd', requestID: 'abc', payment_status: 'PENDING', meta: { ref_id: 'CH3RDcBm1R5lF', verification_type: 'ussd' } } }
  const { request, calls } = answering(() => Response.json(started))
  await chapaClient(KEY, request).charge({ txRef: 'ref-1', amountSantim: 42_000, method: 'telebirr', phone: '0900123456', email: 'a@b.et' })
  assert.equal(calls[0].url, 'https://api.chapa.co/v1/charges?type=telebirr')
  const form = calls[0].init.body as FormData
  assert.deepEqual(Object.fromEntries(form.entries()), { amount: '420.00', currency: 'ETB', tx_ref: 'ref-1', mobile: '0900123456', email: 'a@b.et' })
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, `Bearer ${KEY}`)

  const charge = (res: Response) => chapaClient(KEY, answering(() => res).request).charge({ txRef: 'r', amountSantim: 100, method: 'cbebirr', phone: '0900123456' })
  const badNumber = { message: 'Charge failed to initiate', status: 'failed', data: { meta: { message: 'Invalid Test Number', status: 'failed' } } }
  await assert.rejects(charge(Response.json(badNumber)), (error: Error) => error instanceof ChargeRefused && /Invalid Test Number/.test(error.message) && !error.message.includes(KEY))
  await assert.rejects(charge(Response.json({ message: 'EBirr is disabled temporarily.', status: 'failed', data: null }, { status: 400 })), ChargeRefused)
  for (const res of [new Response('', { status: 502 }), Response.json({}, { status: 429 }), Response.json({ status: 'odd' })]) {
    await assert.rejects(charge(res), (error: Error) => !(error instanceof ChargeRefused))
  }
})
