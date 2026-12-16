import { HttpStatus, Logger } from '@nestjs/common'
import { createPublicKey, createVerify, type JsonWebKey, type KeyObject } from 'node:crypto'
import { env } from '../../../core/config/env'
import { fail } from '../../../common/utils/errors'

export type GoogleProfile = { sub: string; email: string; name: string }

const logger = new Logger('GoogleSignIn')
const CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com'])
/** Clock skew allowed between us and Google. */
const SKEW_SECONDS = 300

/** Client ids allowed as the token's audience: the web client (the app's serverClientId) plus any extra mobile ids. */
export const googleAudiences = () =>
  [env.GOOGLE_CLIENT_ID, ...env.GOOGLE_MOBILE_CLIENT_IDS.split(',')].map((v) => v.trim()).filter(Boolean)

// ── Google's signing keys, cached for as long as Google says (Cache-Control max-age) ──
let keys: { byKid: Map<string, KeyObject>; expiresAt: number } | null = null
let loading: Promise<Map<string, KeyObject>> | null = null

async function fetchKeys(): Promise<Map<string, KeyObject>> {
  const res = await fetch(CERTS_URL, { signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error(`certs ${res.status}`)
  const body = (await res.json()) as { keys?: (JsonWebKey & { kid?: string })[] }
  const byKid = new Map<string, KeyObject>()
  for (const jwk of body.keys ?? []) if (jwk.kid) byKid.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }))
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 3600)
  keys = { byKid, expiresAt: Date.now() + Math.min(Math.max(maxAge, 300), 86_400) * 1000 }
  return byKid
}

async function signingKey(kid: string): Promise<KeyObject | undefined> {
  const fresh = keys && keys.expiresAt > Date.now()
  if (fresh && keys!.byKid.has(kid)) return keys!.byKid.get(kid)
  // Unknown kid means Google rotated keys: refetch (one request shared by concurrent sign-ins).
  try {
    loading ??= fetchKeys().finally(() => (loading = null))
    return (await loading).get(kid)
  } catch (error) {
    // Keep using the last keys if Google is briefly unreachable.
    if (keys?.byKid.has(kid)) return keys.byKid.get(kid)
    logger.error(`Could not load Google signing keys: ${(error as Error).message}`)
    return fail(HttpStatus.SERVICE_UNAVAILABLE, 'GOOGLE_UNREACHABLE', 'Couldn’t reach Google. Check your connection and try again.')
  }
}

const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>

/**
 * Verifies a Google ID token from the mobile app locally: RS256 signature against Google's published keys,
 * then issuer, audience (our client ids), expiry and a verified email. No call to Google per sign-in
 * beyond the cached key set.
 */
export async function verifyGoogleIdToken(idToken: string): Promise<GoogleProfile> {
  const audiences = googleAudiences()
  if (!audiences.length) fail(HttpStatus.SERVICE_UNAVAILABLE, 'GOOGLE_UNAVAILABLE', 'Google sign-in is not set up on the server.')
  const rejected = (why: string): never => {
    logger.warn(`Rejected Google token: ${why}`)
    return fail(HttpStatus.UNAUTHORIZED, 'GOOGLE_FAILED', 'Google sign-in failed. Please try again.')
  }

  const parts = idToken.split('.')
  if (parts.length !== 3) return rejected('not a JWT')
  let header: Record<string, unknown>
  let claims: Record<string, unknown>
  try {
    header = decode(parts[0])
    claims = decode(parts[1])
  } catch {
    return rejected('undecodable')
  }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return rejected(`alg=${String(header.alg)}`)

  const key = await signingKey(header.kid)
  if (!key) return rejected(`unknown kid ${header.kid}`)
  const signatureOk = createVerify('RSA-SHA256').update(`${parts[0]}.${parts[1]}`).verify(key, Buffer.from(parts[2], 'base64url'))
  if (!signatureOk) return rejected('bad signature')

  const now = Date.now() / 1000
  const aud = String(claims.aud ?? '')
  if (!ISSUERS.has(String(claims.iss))) return rejected(`iss=${String(claims.iss)}`)
  // A wrong audience usually means the app's client id is missing from GOOGLE_CLIENT_ID / GOOGLE_MOBILE_CLIENT_IDS.
  if (!audiences.includes(aud)) return rejected(`aud=${aud} is not one of our client ids`)
  if (typeof claims.exp !== 'number' || claims.exp + SKEW_SECONDS < now) return rejected('expired')
  if (typeof claims.iat === 'number' && claims.iat - SKEW_SECONDS > now) return rejected('issued in the future')
  if (typeof claims.sub !== 'string' || !claims.sub) return rejected('no sub')

  const email = typeof claims.email === 'string' ? claims.email : ''
  if (!email || !(claims.email_verified === true || claims.email_verified === 'true')) {
    fail(HttpStatus.UNAUTHORIZED, 'GOOGLE_UNVERIFIED', 'Your Google email is not verified.')
  }
  return { sub: claims.sub, email, name: typeof claims.name === 'string' ? claims.name : '' }
}
