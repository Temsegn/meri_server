import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GoogleRefused, googleClient, SCOPES } from '../../../src/core/google/google'

const APP = { clientId: 'client-1.apps.googleusercontent.com', clientSecret: 'client-secret-value', redirectUri: 'https://api.meri.et/api/v1/rewards/youtube/callback' }
const CHANNEL = 'UCabcdefghijklmnopqrstuv'
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
/** A fake Google: each call takes the next answer (or throws it). */
const google = (...answers: (Response | Error)[]) => {
  const calls: { url: string; init: RequestInit }[] = []
  const request = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const next = answers.shift()
    if (!next || next instanceof Error) throw next ?? new Error('no answer left')
    return next
  }) as typeof fetch
  return { calls, client: googleClient(APP, request) }
}

test('google: the sign-in page asks only for email and read-only YouTube, with PKCE and state, and lets the user choose the account', () => {
  const url = new URL(google().client.authUrl({ state: 'state-1', codeChallenge: 'challenge-1' }))
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
  const params = Object.fromEntries(url.searchParams)
  assert.equal(params.scope, SCOPES.join(' '))
  assert.deepEqual(SCOPES, ['openid', 'email', 'https://www.googleapis.com/auth/youtube.readonly'])
  assert.equal(params.state, 'state-1')
  assert.equal(params.code_challenge, 'challenge-1')
  assert.equal(params.code_challenge_method, 'S256')
  assert.equal(params.prompt, 'select_account')
  assert.equal(params.redirect_uri, APP.redirectUri)
  assert.equal(params.access_type, 'online', 'no refresh token is asked for')
  assert.ok(!url.toString().includes(APP.clientSecret))
})

test('google: the code is exchanged with the verifier and secret in the body, once', async () => {
  const { calls, client } = google(json(200, { access_token: 'token-1', expires_in: 3599 }))
  assert.equal(await client.exchange('code-1', 'verifier-1'), 'token-1')
  const body = new URLSearchParams(String(calls[0].init.body))
  assert.equal(calls[0].url, 'https://oauth2.googleapis.com/token')
  assert.deepEqual([body.get('code'), body.get('code_verifier'), body.get('client_secret'), body.get('grant_type')], ['code-1', 'verifier-1', APP.clientSecret, 'authorization_code'])
})

test('google: a used or expired code is refused; Google failing is a plain error', async () => {
  await assert.rejects(google(json(400, { error: 'invalid_grant' })).client.exchange('old', 'v'), GoogleRefused)
  await assert.rejects(google(json(503, {})).client.exchange('c', 'v'), (error) => !(error instanceof GoogleRefused))
})

test('youtube: a listed subscription means the account follows the channel', async () => {
  const { calls, client } = google(json(200, { kind: 'youtube#subscriptionListResponse', items: [{ id: 'sub-1' }] }))
  assert.equal(await client.follows('token-1', CHANNEL), true)
  const url = new URL(calls[0].url)
  assert.equal(url.pathname, '/youtube/v3/subscriptions')
  assert.deepEqual([url.searchParams.get('mine'), url.searchParams.get('forChannelId'), url.searchParams.get('part')], ['true', CHANNEL, 'id'])
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, 'Bearer token-1')
})

test('youtube: no items means not subscribed', async () => {
  assert.equal(await google(json(200, { items: [] })).client.follows('t', CHANNEL), false)
  assert.equal(await google(json(200, { pageInfo: { totalResults: 0 } })).client.follows('t', CHANNEL), false)
})

test('youtube: a revoked or expired token is refused, not retried', async () => {
  const { calls, client } = google(json(401, { error: { code: 401 } }))
  await assert.rejects(client.follows('t', CHANNEL), GoogleRefused)
  assert.equal(calls.length, 1)
})

test('youtube: a timeout or 5xx is retried once', async () => {
  const flaky = google(new Error('The operation was aborted due to timeout'), json(200, { items: [{ id: 'sub-1' }] }))
  assert.equal(await flaky.client.follows('t', CHANNEL), true)
  assert.equal(flaky.calls.length, 2)
  const down = google(json(503, {}), json(503, {}))
  await assert.rejects(down.client.follows('t', CHANNEL), /HTTP 503/)
})

test('google: the account email is lower-cased', async () => {
  const account = await google(json(200, { sub: '1234', email: 'Abebe@Gmail.com', email_verified: true })).client.account('t')
  assert.deepEqual(account, { id: '1234', email: 'abebe@gmail.com' })
})

test('youtube: a channel comes with its handle and picture, or what it has of them', async () => {
  const { calls, client } = google(json(200, { items: [{ snippet: { title: 'Meri', customUrl: '@merigo', thumbnails: { default: { url: 'https://yt3.ggpht.com/s.jpg' }, medium: { url: 'https://yt3.ggpht.com/m.jpg' } } } }] }))
  assert.deepEqual(await client.channel('t', CHANNEL), { handle: '@merigo', imageUrl: 'https://yt3.ggpht.com/m.jpg' })
  const url = new URL(calls[0].url)
  assert.deepEqual([url.pathname, url.searchParams.get('id'), url.searchParams.get('part')], ['/youtube/v3/channels', CHANNEL, 'snippet'])
  assert.deepEqual(await google(json(200, { items: [{ snippet: {} }] })).client.channel('t', CHANNEL), { handle: null, imageUrl: null })
  assert.equal(await google(json(200, {})).client.channel('t', CHANNEL), null)
})

test('google: revoking never throws', async () => {
  await google(new Error('offline')).client.revoke('t')
})
