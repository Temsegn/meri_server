import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'

const API = 'https://api.chapa.co/v1'
const TIMEOUT_MS = 15_000

export type Checkout = {
  txRef: string
  amountSantim: number
  /** Local format, 09… or 07…, so the payment page is filled in. */
  phone?: string
  /** Fills in the payment page's email field. */
  email?: string
  description: string
  returnUrl?: string
}

/** What Chapa says about a payment. Anything it hasn't settled yet, or doesn't know yet, is `pending`. */
export type Verdict =
  | { status: 'pending' }
  | { status: 'success' | 'failed'; amountSantim: number; currency: string; mode?: string; reference?: string; chargeSantim?: number }

/** Mobile money Chapa can charge in the app: the customer approves a USSD prompt on their phone. */
export const CHARGE_METHODS = ['telebirr', 'mpesa', 'cbebirr'] as const
export type ChargeMethod = (typeof CHARGE_METHODS)[number]
export type Charge = { txRef: string; amountSantim: number; method: ChargeMethod; /** 09… or 07… */ phone: string; email?: string }

/** Chapa refused to start a charge (wrong number, method off), so nothing can be paid on it. Any other error is unknown. */
export class ChargeRefused extends Error {}

/** Money sent out to a bank or mobile-money account. `reference` is ours and must never be sent twice: Chapa accepts repeats. */
export type Payout = { reference: string; amountSantim: number; bankCode: number; accountNumber: string; accountName: string }
export type PayoutBank = { code: number; name: string; mobileMoney: boolean; accountLength: number }
/** What Chapa says about a payout; `unknown` when it can't tell (always, in test mode). */
export type PayoutStatus = 'success' | 'failed' | 'unknown'
/** A payout's outcome, and Chapa's fee for it when Chapa reports one. */
export type PayoutResult = { status: PayoutStatus; chargeSantim?: number }

/** Chapa refused a payout outright, so nothing was sent. Any other error leaves the outcome unknown. */
export class PayoutRefused extends Error {}

const banksAnswer = z.object({
  data: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      acct_length: z.number().int(),
      is_mobilemoney: z.number().nullish(),
      is_active: z.number().nullish(),
      can_process_payouts: z.number().nullish(),
      currency: z.string(),
    }),
  ),
})
const queued = z.object({ status: z.literal('success') })
const statusOf = (data: unknown): string | undefined =>
  Array.isArray(data) ? data.map(statusOf).find(Boolean) : typeof data === 'object' && data ? ((data as { status?: unknown }).status as string | undefined) : undefined

const chargeOf = (data: unknown): unknown => (Array.isArray(data) ? data.map(chargeOf).find((c) => c != null) : typeof data === 'object' && data ? (data as { charge?: unknown }).charge : undefined)
/** A fee in ETB as Chapa writes it ("3.50", 3.5) in santim; nothing when absent or not a number. */
const toSantim = (value: unknown) => {
  const etb = typeof value === 'string' || typeof value === 'number' ? Number(value) : Number.NaN
  return Number.isFinite(etb) && etb > 0 ? Math.round(etb * 100) : undefined
}

const charged = z.object({ status: z.literal('success') })
const initialized = z.object({ status: z.literal('success'), data: z.object({ checkout_url: z.string().url() }) })
const verified = z.object({
  status: z.literal('success'),
  data: z.object({
    status: z.string(),
    amount: z.coerce.number(),
    currency: z.string(),
    mode: z.string().optional(),
    reference: z.string().nullish(),
    /** Chapa's fee, when it reports one. */
    charge: z.coerce.number().nullish(),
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
          email: payment.email,
          return_url: payment.returnUrl,
          customization: { title: 'Meri Premium', description: payment.description },
        }),
      })
      const answer = await res.json().catch(() => null)
      const parsed = initialized.safeParse(answer)
      if (!res.ok || !parsed.success) throw new Error(`Chapa refused the checkout (HTTP ${res.status}): ${reason(answer)}`)
      return parsed.data.data.checkout_url
    },

    /**
     * Asks Chapa to send a payment prompt (USSD) to the customer's phone. Resolves once it was sent; the payment itself
     * is known only from `verify`. Throws `ChargeRefused` when Chapa clearly said no.
     */
    async charge(payment: Charge) {
      const form = new FormData()
      form.append('amount', (payment.amountSantim / 100).toFixed(2))
      form.append('currency', 'ETB')
      form.append('tx_ref', payment.txRef)
      form.append('mobile', payment.phone)
      if (payment.email) form.append('email', payment.email)
      const res = await request(`${API}/charges?type=${payment.method}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${secretKey}`, Accept: 'application/json' },
        body: form,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      const answer = await res.json().catch(() => null)
      if (res.ok && charged.safeParse(answer).success) return
      const message = (answer as { data?: { meta?: { message?: unknown } } } | null)?.data?.meta?.message ?? (answer as { message?: unknown } | null)?.message
      const refused = (res.ok && (answer as { status?: unknown } | null)?.status === 'failed') || (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429)
      throw new (refused ? ChargeRefused : Error)(`Chapa didn't start the charge (HTTP ${res.status}): ${JSON.stringify(message ?? 'no readable answer').slice(0, 300)}`)
    },

    async verify(txRef: string): Promise<Verdict> {
      const res = await call(`/transaction/verify/${encodeURIComponent(txRef)}`)
      const answer = await res.json().catch(() => null)
      // Not found yet (the page was never opened) or still in progress: ask again later.
      if (res.status === 400 || res.status === 404) return { status: 'pending' }
      const parsed = verified.safeParse(answer)
      if (!res.ok || !parsed.success) throw new Error(`Chapa couldn't verify the payment (HTTP ${res.status}): ${reason(answer)}`)
      const { status, amount, currency, mode, reference, charge } = parsed.data.data
      const outcome = status === 'success' ? 'success' : /fail|cancel|revers|refund/i.test(status) ? 'failed' : 'pending'
      if (outcome === 'pending') return { status: 'pending' }
      const chargeSantim = toSantim(charge)
      return { status: outcome, amountSantim: Math.round(amount * 100), currency, mode, reference: reference ?? undefined, ...(chargeSantim ? { chargeSantim } : {}) }
    },

    /** Where payouts can go now, in ETB. */
    async banks(): Promise<PayoutBank[]> {
      const res = await call('/banks')
      const parsed = banksAnswer.safeParse(await res.json().catch(() => null))
      if (!res.ok || !parsed.success) throw new Error(`Chapa couldn't list banks (HTTP ${res.status}).`)
      return parsed.data.data
        .filter((bank) => bank.currency === 'ETB' && bank.is_active === 1 && bank.can_process_payouts === 1)
        .map((bank) => ({ code: bank.id, name: bank.name, mobileMoney: bank.is_mobilemoney === 1, accountLength: bank.acct_length }))
    },

    /** Resolves once Chapa queued it; throws `PayoutRefused` only when Chapa clearly refused (4xx, not 408/429). */
    async transfer(payout: Payout) {
      const res = await call('/transfers', {
        method: 'POST',
        body: JSON.stringify({
          account_name: payout.accountName,
          account_number: payout.accountNumber,
          amount: (payout.amountSantim / 100).toFixed(2),
          currency: 'ETB',
          reference: payout.reference,
          bank_code: payout.bankCode,
        }),
      })
      const answer = await res.json().catch(() => null)
      if (res.ok && queued.safeParse(answer).success) return
      const refused = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429
      throw new (refused ? PayoutRefused : Error)(`Chapa didn't queue the payout (HTTP ${res.status}): ${reason(answer)}`)
    },

    async verifyTransfer(reference: string): Promise<PayoutResult> {
      const res = await call(`/transfers/verify/${encodeURIComponent(reference)}`)
      const answer = res.ok ? ((await res.json().catch(() => null)) as { data?: unknown } | null) : null
      const status = statusOf(answer?.data)
      if (status === 'success') return { status: 'success', chargeSantim: toSantim(chargeOf(answer?.data)) }
      return { status: status && /fail|cancel|revers/i.test(status) ? 'failed' : 'unknown' }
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
