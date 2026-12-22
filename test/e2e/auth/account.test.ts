import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { EventBus } from '../../../src/core/queue/event-bus.service'
import { SmsService } from '../../../src/core/sms/sms.service'
import { PinChanged } from '../../../src/modules/auth/events/pin-changed.event'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode, newPhone } from '../../support/auth'
import { waitFor } from '../../support/wait'

let api: TestApi
let helpers: ReturnType<typeof authHelpers>
const changes: { userId: string; how: string }[] = []
before(async () => {
  api = await startApi()
  helpers = authHelpers(api, provider(api, 'core/database/prisma.service', PrismaService))
  provider(api, 'core/queue/event-bus.service', EventBus).subscribe(PinChanged, 'test.pin-changed', async (event) => void changes.push(event))
})
after(() => api.app.close())

const signedIn = (token: string) => api.call('GET', '/auth/sessions', undefined, token).then((res) => res.status === 200)

test('signed-in routes need a live access token', async () => {
  assert.equal(errorCode(await api.call('GET', '/auth/sessions')), 'UNAUTHENTICATED')
  assert.equal(errorCode(await api.call('GET', '/auth/sessions', undefined, 'not-a-token')), 'UNAUTHENTICATED')
})

test('devices: list, sign one out, sign out here', async () => {
  const first = await helpers.register(undefined, '2580', 'Test phone')
  const second = await helpers.signIn(first.phone, '2580', 'Tecno Spark')

  const list = await api.call('GET', '/auth/sessions', undefined, first.accessToken)
  assert.equal(list.status, 200)
  assert.deepEqual(list.data.items.map((item: { device: string; current: boolean }) => [item.device, item.current]).sort(), [['Tecno Spark', false], ['Test phone', true]])
  assert.deepEqual(Object.keys(list.data.items[0]).sort(), ['createdAt', 'current', 'device', 'id', 'lastUsedAt'])

  const other = list.data.items.find((item: { current: boolean }) => !item.current)
  assert.equal((await api.call('POST', `/auth/sessions/${other.id}/sign-out`, undefined, first.accessToken)).status, 204)
  assert.equal(await signedIn(second.accessToken), false, 'that device is out at once')
  assert.equal(errorCode(await api.call('POST', '/auth/refresh', { refreshToken: second.refreshToken })), 'SESSION_ENDED')
  assert.equal(errorCode(await api.call('POST', `/auth/sessions/${other.id}/sign-out`, undefined, first.accessToken)), 'NOT_FOUND')
  assert.equal(errorCode(await api.call('POST', '/auth/sessions/not-an-id/sign-out', undefined, first.accessToken)), 'VALIDATION')

  assert.equal((await api.call('POST', '/auth/sign-out', undefined, first.accessToken)).status, 204)
  assert.equal(await signedIn(first.accessToken), false)
})

test('devices: nobody can sign out someone else’s device', async () => {
  const mine = await helpers.register()
  const theirs = await helpers.register()
  const [theirSession] = (await api.call('GET', '/auth/sessions', undefined, theirs.accessToken)).data.items
  assert.equal(errorCode(await api.call('POST', `/auth/sessions/${theirSession.id}/sign-out`, undefined, mine.accessToken)), 'NOT_FOUND')
  assert.equal(await signedIn(theirs.accessToken), true)
})

test('pin/reset: unlocks a locked PIN and signs out every other device', async () => {
  const { phone, accessToken, user } = await helpers.register(undefined, '2580')
  const { proof: lockProof } = await helpers.proveNumber(phone)
  for (let i = 0; i < 5; i++) await api.call('POST', '/auth/sign-in', { proof: lockProof, pin: '9999' })
  assert.equal((await helpers.proveNumber(phone)).pinLocked, true)

  const { proof } = await helpers.proveNumber(phone)
  assert.equal(errorCode(await api.call('POST', '/auth/pin/reset', { proof, pin: '1111' })), 'VALIDATION')
  const reset = await api.call('POST', '/auth/pin/reset', { proof, pin: '4071', device: 'New phone' })
  assert.equal(reset.status, 200, JSON.stringify(reset.data))
  assert.equal(reset.data.user.id, user.id)
  assert.equal(await signedIn(accessToken), false, 'the old device is signed out')
  assert.equal(await signedIn(reset.data.accessToken), true)
  assert.equal(errorCode(await api.call('POST', '/auth/pin/reset', { proof, pin: '4071' })), 'VERIFY_AGAIN', 'the proof works once')

  await helpers.signIn(phone, '4071', 'Another phone')
  await waitFor(async () => changes.some((change) => change.userId === user.id && change.how === 'reset'))
})

test('pin/change: needs the current PIN, counts wrong tries, keeps this device and signs out the others', async () => {
  const { phone, accessToken, user } = await helpers.register(undefined, '2580', 'This phone')
  const other = await helpers.signIn(phone, '2580', 'Other phone')

  const same = await api.call('POST', '/auth/pin/change', { currentPin: '2580', newPin: '2580' }, accessToken)
  assert.deepEqual(same.data.error.fields, { newPin: 'Choose a PIN different from the current one.' })
  const wrong = await api.call('POST', '/auth/pin/change', { currentPin: '0000', newPin: '4071' }, accessToken)
  assert.deepEqual([wrong.status, errorCode(wrong)], [400, 'WRONG_PIN'])

  assert.equal((await api.call('POST', '/auth/pin/change', { currentPin: '2580', newPin: '4071' }, accessToken)).status, 204)
  assert.equal(await signedIn(accessToken), true, 'this device stays signed in')
  assert.equal(await signedIn(other.accessToken), false, 'other devices are signed out')
  await helpers.signIn(phone, '4071', 'Third phone')
  await waitFor(async () => changes.some((change) => change.userId === user.id && change.how === 'change'))

  // Five wrong current PINs lock the PIN, exactly like sign-in.
  for (let i = 0; i < 4; i++) await api.call('POST', '/auth/pin/change', { currentPin: '0000', newPin: '1357' }, accessToken)
  assert.equal(errorCode(await api.call('POST', '/auth/pin/change', { currentPin: '0000', newPin: '1357' }, accessToken)), 'PIN_LOCKED')
  assert.equal(errorCode(await api.call('POST', '/auth/pin/change', { currentPin: '4071', newPin: '1357' }, accessToken)), 'PIN_LOCKED')
})

const confirm = (token: string, pin = '2580') => api.call('POST', '/auth/confirm', { pin }, token)

test('confirm: the PIN again gives a 5-minute token; a wrong PIN counts like at sign-in but keeps the session', async () => {
  const user = await helpers.register()
  assert.equal(errorCode(await api.call('POST', '/auth/confirm', {}, user.accessToken)), 'VALIDATION')
  const wrong = await confirm(user.accessToken, '9999')
  assert.deepEqual([wrong.status, wrong.data.error.message], [400, 'Wrong PIN. 4 tries left.'])
  assert.equal(await signedIn(user.accessToken), true)
  const right = await confirm(user.accessToken)
  assert.equal(right.status, 200, JSON.stringify(right.data))
  assert.deepEqual(Object.keys(right.data).sort(), ['confirmToken', 'expiresInSeconds'])
})

test('phone change: the new number by SMS plus a confirm token from this device; the old number is told', async () => {
  const sms = provider(api, 'core/sms/sms.service', SmsService)
  const texts: { phone: string; text: string }[] = []
  const send = sms.send.bind(sms)
  sms.send = async (message) => {
    texts.push(message)
    return send(message)
  }
  try {
    const user = await helpers.register()
    const elsewhere = await helpers.signIn(user.phone, '2580', 'Other phone')
    const otherAccount = await helpers.register()
    const { confirmToken } = (await confirm(user.accessToken)).data
    const change = (proof: string, token = confirmToken) => api.call('POST', '/auth/phone/change', { proof, confirmToken: token }, user.accessToken)

    const newNumber = newPhone()
    const { proof } = await helpers.proveNumber(newNumber)
    assert.equal(errorCode(await change(proof, 'x'.repeat(40))), 'CONFIRM_AGAIN')
    assert.equal(errorCode(await change(proof, (await confirm(elsewhere.accessToken)).data.confirmToken)), 'CONFIRM_AGAIN', 'another device’s token')
    assert.equal(errorCode(await change((await helpers.proveNumber(user.phone)).proof)), 'SAME_PHONE')
    assert.equal(errorCode(await change((await helpers.proveNumber(otherAccount.phone)).proof)), 'PHONE_TAKEN')

    texts.length = 0
    const changed = await change(proof)
    assert.equal(changed.status, 200, JSON.stringify(changed.data))
    assert.equal(changed.data.user.phone, newNumber)
    assert.equal(errorCode(await change(proof)), 'VERIFY_AGAIN', 'a proof works once')
    assert.deepEqual(texts.map((text) => text.phone), [user.phone], 'one text, to the old number')
    assert.match(texts[0].text, /new phone number/)

    await helpers.signIn(newNumber, '2580', 'Test phone')
    assert.equal((await helpers.proveNumber(user.phone)).registered, false, 'the old number is free')
  } finally {
    sms.send = SmsService.prototype.send.bind(sms)
  }
})
