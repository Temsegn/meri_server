import assert from 'node:assert/strict'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import { test } from 'node:test'
import { fcmSender } from '../../../src/core/push/fcm'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const account = { project_id: 'meri-test', client_email: 'push@meri-test.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() }
const message = { title: 'New sign-in', body: 'Your account was signed in on Pixel 8.', data: { type: 'security' } }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

/** A fake Google: hands out an access token, then answers pushes with `push`. */
function google(push: () => Response) {
  const calls: { url: string; init: RequestInit }[] = []
  const request = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return url.startsWith('https://oauth2') ? json(200, { access_token: 'access-1', expires_in: 3_600 }) : push()
  }) as typeof fetch
  return { calls, request }
}

test('fcm: signs a token request with the service account, then sends; the access token is reused', async () => {
  const { calls, request } = google(() => json(200, { name: 'projects/meri-test/messages/1' }))
  const send = fcmSender(account, request)
  assert.equal(await send('device-token', message), 'sent')
  assert.equal(await send('device-token', message), 'sent')
  assert.equal(calls.filter((call) => call.url.startsWith('https://oauth2')).length, 1, 'one access token for both pushes')

  const assertion = new URLSearchParams(String(calls[0].init.body)).get('assertion') ?? ''
  const [header, claims, signature] = assertion.split('.')
  assert.ok(createVerify('RSA-SHA256').update(`${header}.${claims}`).verify(publicKey, Buffer.from(signature, 'base64url')), 'signed with the private key')
  assert.equal(JSON.parse(Buffer.from(claims, 'base64url').toString()).iss, account.client_email)

  const push = calls[1]
  assert.equal(push.url, 'https://fcm.googleapis.com/v1/projects/meri-test/messages:send')
  assert.equal((push.init.headers as Record<string, string>).Authorization, 'Bearer access-1')
  assert.deepEqual(JSON.parse(String(push.init.body)).message, {
    token: 'device-token',
    notification: { title: message.title, body: message.body },
    data: message.data,
    android: { priority: 'high' },
  })
})

test('fcm: an app that is gone is reported, so its token is forgotten', async () => {
  for (const errorCode of ['UNREGISTERED', 'SENDER_ID_MISMATCH']) {
    const { request } = google(() => json(404, { error: { status: 'NOT_FOUND', details: [{ errorCode }] } }))
    assert.equal(await fcmSender(account, request)('device-token', message), 'token-gone')
  }
})

test('fcm: busy, down or refused throws, so the job is tried again; the key never shows', async () => {
  for (const answer of [json(429, { error: { status: 'RESOURCE_EXHAUSTED' } }), new Response('down', { status: 503 })]) {
    const { request } = google(() => answer)
    await assert.rejects(fcmSender(account, request)('device-token', message), (error: Error) => {
      assert.match(error.message, /^Firebase refused the push/)
      assert.doesNotMatch(error.message, /PRIVATE KEY/)
      return true
    })
  }
  const refused = (async () => json(400, { error: 'invalid_grant' })) as typeof fetch
  await assert.rejects(fcmSender(account, refused)('device-token', message), /^Error: Firebase refused the service account/)
})
