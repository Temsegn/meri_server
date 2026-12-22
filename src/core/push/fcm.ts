import { createSign } from 'node:crypto'
import { z } from 'zod'

/** The fields of a Firebase service-account file that sending needs. */
export const serviceAccountSchema = z.object({ project_id: z.string().min(1), client_email: z.string().email(), private_key: z.string().min(1) })
export type ServiceAccount = z.infer<typeof serviceAccountSchema>

export type PushMessage = { title: string; body: string; data?: Record<string, string> }
/** `token-gone`: the app was removed or the token replaced; the caller should forget the token. */
export type PushResult = 'sent' | 'token-gone'

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'
const TIMEOUT_MS = 10_000
const base64url = (value: string | Buffer) => Buffer.from(value).toString('base64url')

/**
 * Firebase Cloud Messaging over its HTTP v1 API, with Node's own crypto and fetch: a short-lived access token is made
 * from the service account (signed JWT), cached, and renewed five minutes before it ends.
 * Throws on anything worth retrying (network, 429, 5xx, an unexpected refusal) so the job queue tries again.
 */
export function fcmSender(account: ServiceAccount, request: typeof fetch = fetch) {
  let cached: { token: string; until: number } | undefined

  async function accessToken() {
    if (cached && cached.until > Date.now()) return cached.token
    const now = Math.floor(Date.now() / 1_000)
    const unsigned = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(
      JSON.stringify({ iss: account.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3_600 }),
    )}`
    const signature = createSign('RSA-SHA256').update(unsigned).sign(account.private_key)
    const res = await request(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${base64url(signature)}` }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const answer = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null
    if (!res.ok || !answer?.access_token) throw new Error(`Firebase refused the service account (HTTP ${res.status}).`)
    cached = { token: answer.access_token, until: Date.now() + ((answer.expires_in ?? 3_600) - 300) * 1_000 }
    return cached.token
  }

  return async function send(token: string, message: PushMessage): Promise<PushResult> {
    const res = await request(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: { token, notification: { title: message.title, body: message.body }, data: message.data, android: { priority: 'high' } },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (res.ok) return 'sent'
    const answer = (await res.json().catch(() => null)) as { error?: { status?: string; details?: { errorCode?: string }[] } } | null
    const code = answer?.error?.details?.find((detail) => detail.errorCode)?.errorCode ?? answer?.error?.status
    if (code === 'UNREGISTERED' || code === 'SENDER_ID_MISMATCH') return 'token-gone'
    throw new Error(`Firebase refused the push (HTTP ${res.status}${code ? `, ${code}` : ''}).`)
  }
}
