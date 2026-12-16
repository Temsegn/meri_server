import assert from 'node:assert/strict'
import { generateKeyPairSync, createSign } from 'node:crypto'
import { test } from 'node:test'

const AUD = 'test-web-client.apps.googleusercontent.com'
process.env.GOOGLE_CLIENT_ID = AUD
process.env.GOOGLE_MOBILE_CLIENT_IDS = ''

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const other = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }

const realFetch = globalThis.fetch
globalThis.fetch = (async (url: string | URL) => {
  if (String(url).includes('oauth2/v3/certs')) return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'cache-control': 'max-age=3600' } })
  return realFetch(url)
}) as typeof fetch

const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url')
function token(claims: Record<string, unknown>, key = privateKey, kid = 'k1') {
  const head = `${b64({ alg: 'RS256', kid, typ: 'JWT' })}.${b64(claims)}`
  return `${head}.${createSign('RSA-SHA256').update(head).sign(key).toString('base64url')}`
}
const now = Math.floor(Date.now() / 1000)
const good = { iss: 'https://accounts.google.com', aud: AUD, sub: '1234', email: 'a@b.c', email_verified: true, name: 'Abebe', iat: now, exp: now + 3600 }
const code = async (p: Promise<unknown>) => {
  try {
    await p
    return 'OK'
  } catch (e) {
    return (e as { response?: { code?: string } }).response?.code
  }
}

test('accepts a genuine Google ID token', async () => {
  const { verifyGoogleIdToken } = await import('../../src/modules/identity/auth/google-id-token')
  assert.deepEqual(await verifyGoogleIdToken(token(good)), { sub: '1234', email: 'a@b.c', name: 'Abebe' })
})

test('rejects forged, foreign, expired, unverified and malformed tokens', async () => {
  const { verifyGoogleIdToken } = await import('../../src/modules/identity/auth/google-id-token')
  assert.equal(await code(verifyGoogleIdToken(token(good, other.privateKey))), 'GOOGLE_FAILED', 'signed by someone else')
  assert.equal(await code(verifyGoogleIdToken(token({ ...good, aud: 'someone-elses-app' }))), 'GOOGLE_FAILED', 'other audience')
  assert.equal(await code(verifyGoogleIdToken(token({ ...good, iss: 'evil.com' }))), 'GOOGLE_FAILED', 'other issuer')
  assert.equal(await code(verifyGoogleIdToken(token({ ...good, exp: now - 3600 }))), 'GOOGLE_FAILED', 'expired')
  assert.equal(await code(verifyGoogleIdToken(token({ ...good, email_verified: false }))), 'GOOGLE_UNVERIFIED')
  assert.equal(await code(verifyGoogleIdToken('eyJhbGciOiJSUzI1NiJ9.not-a-real-google-token.sig')), 'GOOGLE_FAILED', 'garbage')
  const [h, , s] = token(good).split('.')
  assert.equal(await code(verifyGoogleIdToken(`${h}.${b64({ ...good, sub: 'attacker' })}.${s}`)), 'GOOGLE_FAILED', 'tampered claims')
})
