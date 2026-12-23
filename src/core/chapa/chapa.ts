import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'

const API = 'https://api.chapa.co/v1'
const TIMEOUT_MS = 15_000

export type Checkout = {
  txRef: string
  amountSantim: number
  /** Local format, 09… or 07…, so the payment page is filled in. */
  phone?: string
  description: string
  returnUrl?: string
}

/** What Chapa says about a payment. Anything it hasn't settled yet, or doesn't know yet, is `pending`. */
export type Verdict = { status: 'pending' } | { status: 'success' | 'failed'; amountSantim: number; currency: string; mode?: string; reference?: string }

const initialized = z.object({ status: z.literal('success'), data: z.object({ checkout_url: z.string().url() }) })
const verified = z.object({
  status: z.literal('success'),
  data: z.object({
    status: z.string(),
    amount: z.coerce.number(),
    currency: z.string(),
    mode: z.string().optional(),
    reference: z.string().nullish(),
  }),
})

/**
 * Chapa's payments API through Node's own fetch. The secret key goes only in the Authorization header; errors carry
 * Chapa's message but never the key. Throws on network trouble and refusals, so callers retry or report it.
 */
export function chapaClient(secretKey: string, request: typeof fetch = fetch) {
  const call = (path: string, init: RequestInit = {}) =>
    request(`${API}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

  return {
    /** Starts a payment; returns the page where the user pays. */
    async checkout(payment: Checkout) {
      const res = await call('/transaction/initialize', {
        method: 'POST',
        body: JSON.stringify({
          amount: (payment.amountSantim / 100).toFixed(2),
          currency: 'ETB',
          tx_ref: payment.txRef,
          phone_number: payment.phone,
          return_url: payment.returnUrl,
          customization: { title: 'Meri Premium', description: payment.description },
        }),
      })
      const answer = await res.json().catch(() => null)
      const parsed = initialized.safeParse(answer)
      if (!res.ok || !parsed.success) throw new Error(`Chapa refused the checkout (HTTP ${res.status}): ${reason(answer)}`)
      return parsed.data.data.checkout_url
    },

    async verify(txRef: string): Promise<Verdict> {
      const res = await call(`/transaction/verify/${encodeURIComponent(txRef)}`)
      const answer = await res.json().catch(() => null)
      // Not found yet (the page was never opened) or still in progress: ask again later.
      if (res.status === 400 || res.status === 404) return { status: 'pending' }
      const parsed = verified.safeParse(answer)
      if (!res.ok || !parsed.success) throw new Error(`Chapa couldn't verify the payment (HTTP ${res.status}): ${reason(answer)}`)
      const { status, amount, currency, mode, reference } = parsed.data.data
      const outcome = status === 'success' ? 'success' : /fail|cancel|revers|refund/i.test(status) ? 'failed' : 'pending'
      if (outcome === 'pending') return { status: 'pending' }
      return { status: outcome, amountSantim: Math.round(amount * 100), currency, mode, reference: reference ?? undefined }
    },
  }
}

/**
 * Whether a webhook came from Chapa. Chapa signs with HMAC-SHA256 (hex): `x-chapa-signature` over the body,
 * `chapa-signature` over the secret itself; its docs differ on whether the secret is the key or the webhook hash, so
 * both are tried. Never enough on its own to give anything: the payment is always confirmed with `verify`.
 */
export function signedByChapa(rawBody: Buffer, headers: Record<string, string | string[] | undefined>, secrets: string[]) {
  const header = (name: string) => (typeof headers[name] === 'string' ? (headers[name] as string) : undefined)
  const same = (given: string | undefined, expected: string) =>
    given !== undefined && given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected))
  const hmac = (secret: string, data: string | Buffer) => createHmac('sha256', secret).update(data).digest('hex')
  return secrets.some((secret) => same(header('x-chapa-signature'), hmac(secret, rawBody)) || same(header('chapa-signature'), hmac(secret, secret)))
}

function reason(answer: unknown) {
  const message = (answer as { message?: unknown } | null)?.message
  return JSON.stringify(message ?? 'no readable answer').slice(0, 300)
}
