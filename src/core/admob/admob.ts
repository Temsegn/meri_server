import { createPublicKey, type KeyObject, verify } from 'node:crypto'
import { z } from 'zod'

const KEYS_URL = 'https://www.gstatic.com/admob/reward/verifier-keys.json'
const TIMEOUT_MS = 10_000
const KEEP_KEYS_MS = 24 * 3_600_000
/** An unknown key id fetches the keys again, but not more often than this. */
const REFETCH_MS = 5 * 60_000

/** A reward AdMob signed: the ad was watched to the end. `userId` is what the app set in server-side verification. */
export type AdReward = { transactionId: string; userId: string; adUnit: string; rewardAmount: number; timestamp: number }

const keysAnswer = z.object({ keys: z.array(z.object({ keyId: z.coerce.string(), pem: z.string() })) })

/**
 * Checks AdMob server-side verification callbacks: AdMob signs the query string with ECDSA (SHA-256) using a key
 * Google publishes; only a correct signature counts, so the app can never claim an ad it didn't watch.
 */
export function admobVerifier(request: typeof fetch = fetch) {
  let keys = new Map<string, KeyObject>()
  let fetchedAt = 0

  async function load() {
    const res = await request(KEYS_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    const parsed = keysAnswer.safeParse(await res.json().catch(() => null))
    if (!res.ok || !parsed.success) throw new Error(`AdMob's verifier keys didn't load (HTTP ${res.status}).`)
    keys = new Map(parsed.data.keys.map((key) => [key.keyId, createPublicKey(key.pem)]))
    fetchedAt = Date.now()
  }

  async function key(id: string) {
    const age = Date.now() - fetchedAt
    if (age > KEEP_KEYS_MS || (!keys.has(id) && age > REFETCH_MS)) await load()
    return keys.get(id)
  }

  return {
    /** The reward in a callback's raw query string, or null when it isn't signed by AdMob. */
    async reward(rawQuery: string): Promise<AdReward | null> {
      const at = rawQuery.indexOf('&signature=')
      if (at < 0) return null
      const params = new URLSearchParams(rawQuery)
      const [signature, keyId, transactionId, userId] = ['signature', 'key_id', 'transaction_id', 'user_id'].map((name) => params.get(name) ?? '')
      if (!signature || !keyId || !transactionId || !userId) return null
      const publicKey = await key(keyId)
      if (!publicKey) return null
      const valid = verify('sha256', Buffer.from(rawQuery.slice(0, at)), { key: publicKey, dsaEncoding: 'der' }, Buffer.from(signature, 'base64url'))
      if (!valid) return null
      return { transactionId, userId, adUnit: params.get('ad_unit') ?? '', rewardAmount: Number(params.get('reward_amount') ?? 0), timestamp: Number(params.get('timestamp') ?? 0) }
    },
  }
}

export type AdmobVerifier = ReturnType<typeof admobVerifier>
