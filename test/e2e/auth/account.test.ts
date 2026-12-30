import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { EventBus } from '../../../src/core/queue/event-bus.service'
import { MailService } from '../../../src/core/mail/mail.service'
import { PinChanged } from '../../../src/modules/auth/events/pin-changed.event'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode, newEmail } from '../../support/auth'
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

test('one phone at a time: signing in on another phone signs this one out', async () => {
  const first = await helpers.register(undefined, '258036', 'Test phone')
  const second = await helpers.signIn(first.email, '258036', 'Tecno Spark')
  assert.equal(await signedIn(first.accessToken), false, 'the earlier phone is out at once')
  assert.equal(errorCode(await api.call('POST', '/auth/refresh', { refreshToken: first.refreshToken })), 'SESSION_ENDED')
  assert.equal(await signedIn(second.accessToken), true)
  const list = await api.call('GET', '/auth/sessions', undefined, second.accessToken)
  assert.deepEqual(list.data.items.map((item: { device: string }) => item.device), ['Tecno Spark'])
})

test('devices: list, sign one out, sign out here', async () => {
  const first = await helpers.register(undefined, '258036', 'Test phone')
  // A phone already signed in (signing in through the API would end the first session).
  const second = await helpers.otherDevice(first.user.id, 'Tecno Spark')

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

test('pin/reset: an emailed code unlocks a locked PIN and signs out every other device', async () => {
  const { email, accessToken, user } = await helpers.register(undefined, '258036')
  for (let i = 0; i < 5; i++) await api.call('POST', '/auth/sign-in', { email, pin: '999999' })
  assert.equal(errorCode(await api.call('POST', '/auth/sign-in', { email, pin: '258036' })), 'PIN_LOCKED')
  assert.equal((await helpers.proveEmail(email)).pinLocked, true)

  const { proof } = await helpers.proveEmail(email)
  assert.equal(errorCode(await api.call('POST', '/auth/pin/reset', { proof, pin: '12345' })), 'VALIDATION')
  const reset = await api.call('POST', '/auth/pin/reset', { proof, pin: '407162', device: 'New phone' })
  assert.equal(reset.status, 200, JSON.stringify(reset.data))
  assert.equal(reset.data.user.id, user.id)
  assert.equal(await signedIn(accessToken), false, 'the old device is signed out')
  assert.equal(await signedIn(reset.data.accessToken), true)
  assert.equal(errorCode(await api.call('POST', '/auth/pin/reset', { proof, pin: '407162' })), 'VERIFY_AGAIN', 'the proof works once')

  await helpers.signIn(email, '407162', 'Another phone')
  await waitFor(async () => changes.some((change) => change.userId === user.id && change.how === 'reset'))
})

test('pin/change: needs the current PIN, counts wrong tries, keeps this device and signs out the others', async () => {
  const { accessToken, user } = await helpers.register(undefined, '258036', 'This phone')
  const other = await helpers.otherDevice(user.id, 'Other phone')

  const same = await api.call('POST', '/auth/pin/change', { currentPin: '258036', newPin: '258036' }, accessToken)
  assert.deepEqual(same.data.error.fields, { newPin: 'Choose a PIN different from the current one.' })
  const wrong = await api.call('POST', '/auth/pin/change', { currentPin: '000000', newPin: '407162' }, accessToken)
  assert.deepEqual([wrong.status, errorCode(wrong)], [400, 'WRONG_PIN'])

  assert.equal((await api.call('POST', '/auth/pin/change', { currentPin: '258036', newPin: '407162' }, accessToken)).status, 204)
  assert.equal(await signedIn(accessToken), true, 'this device stays signed in')
  assert.equal(await signedIn(other.accessToken), false, 'other devices are signed out')
  assert.equal((await confirm(accessToken, '407162')).status, 200, 'the new PIN works')
  await waitFor(async () => changes.some((change) => change.userId === user.id && change.how === 'change'))

  // Five wrong current PINs lock the PIN, exactly like sign-in.
  for (let i = 0; i < 4; i++) await api.call('POST', '/auth/pin/change', { currentPin: '000000', newPin: '135790' }, accessToken)
  assert.equal(errorCode(await api.call('POST', '/auth/pin/change', { currentPin: '000000', newPin: '135790' }, accessToken)), 'PIN_LOCKED')
  assert.equal(errorCode(await api.call('POST', '/auth/pin/change', { currentPin: '407162', newPin: '135790' }, accessToken)), 'PIN_LOCKED')
})

const confirm = (token: string, pin = '258036') => api.call('POST', '/auth/confirm', { pin }, token)

test('confirm: the PIN again gives a 5-minute token; a wrong PIN counts like at sign-in but keeps the session', async () => {
  const user = await helpers.register()
  assert.equal(errorCode(await api.call('POST', '/auth/confirm', {}, user.accessToken)), 'VALIDATION')
  const wrong = await confirm(user.accessToken, '999999')
  assert.deepEqual([wrong.status, wrong.data.error.message], [400, 'Wrong PIN. 4 tries left.'])
  assert.equal(await signedIn(user.accessToken), true)
  const right = await confirm(user.accessToken)
  assert.equal(right.status, 200, JSON.stringify(right.data))
  assert.deepEqual(Object.keys(right.data).sort(), ['confirmToken', 'expiresInSeconds'])
})

test('email change: the new address by emailed code plus a confirm token from this device; the old address is told', async () => {
  const mail = provider(api, 'core/mail/mail.service', MailService)
  const outbox: { to: string; text: string }[] = []
  const send = mail.send
  mail.send = async (message) => {
    outbox.push(message)
    return send.call(mail, message)
  }
  try {
    // A confirm token from a session that has since ended (signing in on another phone ends it).
    const earlier = await helpers.register()
    const staleToken = (await confirm(earlier.accessToken)).data.confirmToken as string
    const user = { ...earlier, ...(await helpers.signIn(earlier.email, '258036', 'Other phone')) }
    const otherAccount = await helpers.register()
    const { confirmToken } = (await confirm(user.accessToken)).data
    const change = (proof: string, token = confirmToken) => api.call('POST', '/auth/email/change', { proof, confirmToken: token }, user.accessToken)

    const newAddress = newEmail()
    const { proof } = await helpers.proveEmail(newAddress)
    assert.equal(errorCode(await change(proof, 'x'.repeat(40))), 'CONFIRM_AGAIN')
    assert.equal(errorCode(await change(proof, staleToken)), 'CONFIRM_AGAIN', 'another session’s token')
    assert.equal(errorCode(await change((await helpers.proveEmail(user.email)).proof)), 'SAME_EMAIL')
    assert.equal(errorCode(await change((await helpers.proveEmail(otherAccount.email)).proof)), 'EMAIL_TAKEN')

    outbox.length = 0
    const changed = await change(proof)
    assert.equal(changed.status, 200, JSON.stringify(changed.data))
    assert.equal(changed.data.user.email, newAddress)
    assert.equal(errorCode(await change(proof)), 'VERIFY_AGAIN', 'a proof works once')
    assert.deepEqual(outbox.map((message) => message.to), [user.email], 'one email, to the old address')
    assert.match(outbox[0].text, /new email address/)

    await helpers.signIn(newAddress, '258036', 'Test phone')
    assert.equal(errorCode(await api.call('POST', '/auth/sign-in', { email: user.email, pin: '258036' })), 'WRONG_EMAIL_OR_PIN', 'the old address no longer signs in')
    assert.equal((await helpers.proveEmail(user.email)).registered, false, 'the old address is free')
  } finally {
    mail.send = send
  }
})
