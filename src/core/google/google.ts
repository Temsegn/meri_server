import { z } from 'zod'

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo'
const SUBSCRIPTIONS_URL = 'https://www.googleapis.com/youtube/v3/subscriptions'
const CHANNELS_URL = 'https://www.googleapis.com/youtube/v3/channels'
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke'
const TIMEOUT_MS = 10_000
/** The least access that answers "does this account follow the channel": read-only YouTube, and who the account is. */
export const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/youtube.readonly']

export type GoogleApp = { clientId: string; clientSecret: string; redirectUri: string }
export type GoogleAccount = { id: string; email: string }
export type ChannelDetails = { handle: string | null; imageUrl: string | null }

/** Google refused the sign-in itself: the code expired or was used, or access was revoked. Trying again won't help. */
export class GoogleRefused extends Error {}

const tokens = z.object({ access_token: z.string().min(1) })
const userinfo = z.object({ sub: z.string().min(1), email: z.string().email() })
const subscriptions = z.object({ items: z.array(z.object({ id: z.string() })).default([]) })
const picture = z.object({ url: z.string().url().startsWith('https://') }).optional()
const channels = z.object({
  items: z.array(z.object({ snippet: z.object({ customUrl: z.string().optional(), thumbnails: z.object({ medium: picture, default: picture }).default({}) }) })).default([]),
})

/**
 * Google sign-in and the YouTube Data API v3 through Node's own fetch. Tokens live only for one check and are never
 * logged; errors name the step and the HTTP status, never a token or the client secret.
 */
export function googleClient(app: GoogleApp, request: typeof fetch = fetch) {
  const send = (url: string, init: RequestInit = {}) => request(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  /** Reads are retried once when Google or the network fails; a refusal (4xx) is final. */
  async function read(url: string, accessToken: string) {
    const go = () => send(url, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' } })
    let res = await go().catch(() => null)
    if (!res || res.status >= 500) res = await go()
    if (res.status === 401 || res.status === 403) throw new GoogleRefused(`Google refused the request (HTTP ${res.status}).`)
    if (!res.ok) throw new Error(`Google answered HTTP ${res.status}.`)
    return res.json()
  }

  return {
    /** Google's sign-in page. `state` comes back to the callback unchanged; PKCE ties the code to this server. */
    authUrl({ state, codeChallenge }: { state: string; codeChallenge: string }) {
      const url = new URL(AUTH_URL)
      url.search = new URLSearchParams({
        client_id: app.clientId,
        redirect_uri: app.redirectUri,
        response_type: 'code',
        scope: SCOPES.join(' '),
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        access_type: 'online',
        include_granted_scopes: 'false',
        prompt: 'select_account',
      }).toString()
      return url.toString()
    },

    /** Trades the one-time code for an access token. Not retried: a code works once. */
    async exchange(code: string, codeVerifier: string) {
      const res = await send(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({
          code,
          code_verifier: codeVerifier,
          client_id: app.clientId,
          client_secret: app.clientSecret,
          redirect_uri: app.redirectUri,
          grant_type: 'authorization_code',
        }),
      })
      const parsed = tokens.safeParse(await res.json().catch(() => null))
      if (res.status >= 400 && res.status < 500) throw new GoogleRefused(`Google refused the sign-in code (HTTP ${res.status}).`)
      if (!res.ok || !parsed.success) throw new Error(`Google couldn't finish the sign-in (HTTP ${res.status}).`)
      return parsed.data.access_token
    },

    async account(accessToken: string): Promise<GoogleAccount> {
      const parsed = userinfo.safeParse(await read(USERINFO_URL, accessToken))
      if (!parsed.success) throw new Error('Google sent an account without an email.')
      return { id: parsed.data.sub, email: parsed.data.email.toLowerCase() }
    },

    /** Whether the signed-in account follows the channel: YouTube lists the subscription only if it exists. */
    async follows(accessToken: string, channelId: string) {
      const url = `${SUBSCRIPTIONS_URL}?${new URLSearchParams({ part: 'id', mine: 'true', forChannelId: channelId, maxResults: '1' })}`
      const parsed = subscriptions.safeParse(await read(url, accessToken))
      if (!parsed.success) throw new Error('YouTube sent an answer this server doesn’t understand.')
      return parsed.data.items.length > 0
    },

    /** The channel's @handle and picture, or null when YouTube has no such channel. */
    async channel(accessToken: string, channelId: string): Promise<ChannelDetails | null> {
      const parsed = channels.safeParse(await read(`${CHANNELS_URL}?${new URLSearchParams({ part: 'snippet', id: channelId })}`, accessToken))
      if (!parsed.success) throw new Error('YouTube sent an answer this server doesn’t understand.')
      const snippet = parsed.data.items[0]?.snippet
      return snippet ? { handle: snippet.customUrl ?? null, imageUrl: (snippet.thumbnails.medium ?? snippet.thumbnails.default)?.url ?? null } : null
    },

    /** Gives the access back as soon as the check is done. Best effort: the token expires within an hour anyway. */
    async revoke(accessToken: string) {
      await send(REVOKE_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: accessToken }) }).catch(() => undefined)
    },
  }
}

export type GoogleClient = ReturnType<typeof googleClient>
