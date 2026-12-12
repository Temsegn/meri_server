/**
 * Pure helpers for talking to Gemini reliably: which failures are worth retrying, how long to wait,
 * and how to sanitize what the model asks the app to do. No env or Nest imports, so they're unit-testable.
 */

/** 408/429 and 5xx are transient on Gemini (overload, quota bursts, deploys); 4xx otherwise are our bug. */
export function isRetryableStatus(status: number) {
  return status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504
}

/**
 * Exponential backoff with full jitter (AWS style), capped. A server Retry-After wins when it's sane.
 * attempt is 0 for the first retry.
 */
export function backoffMs(attempt: number, retryAfterHeader?: string | null, random = Math.random) {
  const retryAfter = retryAfterHeader ? Number(retryAfterHeader) : NaN
  if (Number.isFinite(retryAfter) && retryAfter >= 0 && retryAfter <= 20) return Math.round(retryAfter * 1000)
  const cap = Math.min(8_000, 500 * 2 ** attempt)
  return Math.round(250 + random() * cap)
}

export type ToolCall = { name: string; args: Record<string, unknown> }

/**
 * Keeps only calls to tools we declared, with object args, de-duplicated and capped, so a confused
 * model can't flood the device with actions or call something that doesn't exist.
 */
export function sanitizeCalls(calls: ToolCall[], allowed: ReadonlySet<string>, max = 25): ToolCall[] {
  const seen = new Set<string>()
  const out: ToolCall[] = []
  for (const call of calls) {
    if (!allowed.has(call.name)) continue
    const args = call.args && typeof call.args === 'object' && !Array.isArray(call.args) ? call.args : {}
    const key = `${call.name}:${JSON.stringify(args)}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ name: call.name, args })
    if (out.length >= max) break
  }
  return out
}

/** Ethiopic script (Amharic, Tigrinya…) → 'am'; anything else → 'en'. Used to answer in the language the user spoke. */
export function detectLanguage(text: string): 'am' | 'en' {
  let ethiopic = 0
  let latin = 0
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    if ((code >= 0x1200 && code <= 0x139f) || (code >= 0x2d80 && code <= 0x2ddf) || (code >= 0xab00 && code <= 0xab2f)) ethiopic++
    else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) latin++
  }
  return ethiopic > 0 && ethiopic >= latin / 3 ? 'am' : 'en'
}

/** Caps a JSON context so one huge account can't blow the prompt (and the bill). Drops the largest arrays' tails first. */
export function boundedJson(value: unknown, maxChars = 120_000): string {
  let json = JSON.stringify(value)
  if (json.length <= maxChars || !value || typeof value !== 'object') return json.slice(0, maxChars)
  const copy = structuredClone(value) as Record<string, unknown>
  for (let pass = 0; pass < 8 && json.length > maxChars; pass++) {
    const arrays = Object.entries(copy).filter((e): e is [string, unknown[]] => Array.isArray(e[1]) && e[1].length > 1)
    if (!arrays.length) break
    arrays.sort((a, b) => JSON.stringify(b[1]).length - JSON.stringify(a[1]).length)
    const [key, list] = arrays[0]
    copy[key] = list.slice(0, Math.ceil(list.length / 2))
    json = JSON.stringify(copy)
  }
  return json.length <= maxChars ? json : json.slice(0, maxChars)
}

/**
 * Per-model circuit breaker. After `threshold` failures in a row the model is skipped for `coolDownMs`
 * (requests go straight to the fallback), then one trial request is let through (half-open).
 */
export class CircuitBreaker {
  private failures = 0
  private openUntil = 0
  private trialInFlight = false

  constructor(
    private readonly threshold = 3,
    private readonly coolDownMs = 60_000,
    private readonly now = () => Date.now(),
  ) {}

  /** Whether a request may use this model now. */
  allow(): boolean {
    if (this.failures < this.threshold) return true
    if (this.now() < this.openUntil || this.trialInFlight) return false
    this.trialInFlight = true
    return true
  }

  success() {
    this.failures = 0
    this.trialInFlight = false
  }

  failure() {
    this.failures++
    this.trialInFlight = false
    if (this.failures >= this.threshold) this.openUntil = this.now() + this.coolDownMs
  }

  get open() {
    return this.failures >= this.threshold && this.now() < this.openUntil
  }
}

const CLAIM_EN =
  /\b(i['’]?ve|i have|i)\s+((?:just|also|now|already|successfully|gone\s+ahead\s+and)\s+)?(added|created|set|scheduled|recorded|logged|saved|noted|checked|marked|updated|changed|moved|renamed|deleted|removed|planned|put|written|wrote|booked)\b|\b(has|have)\s+been\s+(added|created|set|scheduled|recorded|logged|saved|updated|deleted|removed|planned)\b/i
// Amharic first-person perfect ("…ያለሁ" / "…ቻለሁ": መዝግቤያለሁ, ጨምሬያለሁ) and "…ተደርጓል / ተመዝግቧል / ተጨምሯል".
const CLAIM_AM = /[ሀ-፿]+(ያለሁ|ቻለሁ)|(ተመዝግቧል|ተጨምሯል|ተቀምጧል|ተይዟል|ተሰርዟል|ተቀይሯል|ተደርጓል)/

/** The reply says it changed something in the app. With no tool call, that would be a false "done". */
export function claimsAction(reply: string) {
  return CLAIM_EN.test(reply) || CLAIM_AM.test(reply)
}

/**
 * Hedged request: starts `second` when `first` is still running after `delayMs` (or as soon as `first`
 * fails with an error `isTransient` accepts) and settles with whichever succeeds first. A non-transient
 * failure (a safety block, a bad request) is final. Rejects with the last error when both fail.
 */
export function hedge<T>(
  first: Promise<T>,
  startSecond: (() => Promise<T>) | undefined,
  delayMs: number,
  isTransient: (error: unknown) => boolean,
  onLaunch?: (reason: 'slow' | 'failed') => void,
): Promise<T> {
  if (!startSecond) return first
  return new Promise<T>((resolve, reject) => {
    let launched = false
    let running = 1
    let done = false
    const win = (value: T) => {
      done = true
      clearTimeout(timer)
      resolve(value)
    }
    const lose = (error: unknown) => {
      running--
      if (done) return
      if (!isTransient(error)) {
        done = true
        clearTimeout(timer)
        return reject(error)
      }
      if (!launched) return launch('failed')
      if (running === 0) {
        done = true
        reject(error)
      }
    }
    const launch = (reason: 'slow' | 'failed') => {
      if (launched || done) return
      launched = true
      clearTimeout(timer)
      running++
      onLaunch?.(reason)
      startSecond().then(win, lose)
    }
    const timer = setTimeout(() => launch('slow'), delayMs)
    first.then(win, lose)
  })
}
