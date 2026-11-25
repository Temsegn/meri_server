import { HttpStatus, Injectable, Logger } from '@nestjs/common'
import { setTimeout as sleep } from 'node:timers/promises'
import { env } from '../config/env'
import { fail } from '../common/errors'
import { CircuitBreaker, backoffMs, isRetryableStatus } from './gemini.policy'

/**
 * Parts are kept exactly as Gemini returns them. Gemini 3 attaches a `thoughtSignature` to parts
 * (often on functionCall parts) that must be sent back unchanged in the next turn, so never rebuild them.
 */
export type GeminiPart =
  | { text: string; thoughtSignature?: string }
  | { functionCall: { id?: string; name: string; args?: Record<string, unknown> }; thoughtSignature?: string }
  | { functionResponse: { id?: string; name: string; response: Record<string, unknown> } }
export type GeminiContent = { role: 'user' | 'model'; parts: GeminiPart[] }
export type FunctionDeclaration = { name: string; description: string; parameters: Record<string, unknown> }
export type ThinkingLevel = 'low' | 'medium' | 'high'

type GenerateOptions = {
  system: string
  contents: GeminiContent[]
  tools?: FunctionDeclaration[]
  /** 'NONE' forces a plain text answer even when tools are declared; 'ANY' forces at least one tool call. */
  toolMode?: 'AUTO' | 'NONE' | 'ANY'
  json?: Record<string, unknown>
  /** Gemini 3 replaces temperature/topP/topK (deprecated, ignored) with a thinking level. */
  thinking?: ThinkingLevel
  maxOutputTokens?: number
  /** Short label for logs ("chat", "notes:summarize"…). */
  label?: string
  /** Absolute time (ms epoch) by which this call must finish; shared by the calls of one request. */
  deadlineAt?: number
}

type GeminiResponse = {
  candidates?: { content?: GeminiContent; finishReason?: string }[]
  promptFeedback?: { blockReason?: string }
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; totalTokenCount?: number }
}

class Retryable extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfter?: string | null,
  ) {
    super(message)
  }
}

/**
 * Client for the Gemini REST API (generateContent) with production behaviour:
 * timeouts, retries with backoff + jitter on transient failures, an optional fallback model,
 * a retry when the model emits a malformed function call, and token/latency logging.
 */
@Injectable()
export class GeminiClient {
  private readonly logger = new Logger(GeminiClient.name)
  private readonly breakers = new Map<string, CircuitBreaker>()

  private breaker(model: string) {
    let b = this.breakers.get(model)
    if (!b) this.breakers.set(model, (b = new CircuitBreaker()))
    return b
  }

  get enabled() {
    return Boolean(env.GEMINI_API_KEY)
  }

  get model() {
    return env.GEMINI_MODEL
  }

  async generate(options: GenerateOptions): Promise<GeminiContent> {
    if (!this.enabled) fail(HttpStatus.SERVICE_UNAVAILABLE, 'AI_UNAVAILABLE', 'Meri Assistant is not configured on the server yet.')
    const models = [env.GEMINI_MODEL, env.GEMINI_FALLBACK_MODEL].filter((m, i, all) => m && all.indexOf(m) === i)
    const deadline = Math.min(options.deadlineAt ?? Infinity, Date.now() + env.GEMINI_DEADLINE_MS)
    // Skip a model whose breaker is open, unless it's the only one left.
    const usable = models.filter((m, i) => i === models.length - 1 || this.breaker(m).allow())
    let last: Retryable | undefined
    for (const [index, model] of usable.entries()) {
      const hasFallback = index < usable.length - 1
      // With a fallback available: one retry, and leave the fallback enough time to answer.
      const retries = hasFallback ? Math.min(1, env.GEMINI_MAX_RETRIES) : env.GEMINI_MAX_RETRIES
      // Only try the main model when there's time for it and the fallback; otherwise go straight to the fallback.
      const budget = hasFallback ? deadline - 15_000 : deadline
      if (hasFallback && budget - Date.now() < 5_000) continue
      try {
        const answer = await this.withRetries(model, options, retries, budget, hasFallback ? 15_000 : env.GEMINI_TIMEOUT_MS)
        this.breaker(model).success()
        return answer
      } catch (error) {
        if (!(error instanceof Retryable)) {
          // The model answered (e.g. a safety block or a bad request): it's reachable, so don't trip the breaker.
          this.breaker(model).success()
          throw error
        }
        this.breaker(model).failure()
        last = error
        if (hasFallback) {
          this.logger.warn(`Gemini ${model} failing (${error.status})${this.breaker(model).open ? ' — circuit open for 60s' : ''}; using ${usable.at(-1)}`)
        }
      }
    }
    if (last?.status === 429) fail(HttpStatus.TOO_MANY_REQUESTS, 'AI_BUSY', 'Meri Assistant is busy right now. Try again in a minute.')
    return fail(HttpStatus.BAD_GATEWAY, 'AI_FAILED', 'Meri Assistant could not be reached. Please try again.')
  }

  private async withRetries(model: string, options: GenerateOptions, retries: number, deadline: number, attemptTimeout: number): Promise<GeminiContent> {
    let malformedRetried = false
    for (let attempt = 0; ; attempt++) {
      const remaining = deadline - Date.now()
      if (remaining < 3_000) throw new Retryable('out of time', 504)
      try {
        const result = await this.once(model, options, Math.min(attemptTimeout, remaining))
        if (result === 'MALFORMED' && !malformedRetried) {
          malformedRetried = true
          attempt--
          continue
        }
        if (result === 'MALFORMED') fail(HttpStatus.BAD_GATEWAY, 'AI_FAILED', 'Meri Assistant got confused by that request. Please rephrase it.')
        return result
      } catch (error) {
        if (!(error instanceof Retryable) || attempt >= retries) throw error
        const wait = backoffMs(attempt, error.retryAfter)
        if (Date.now() + wait + 3_000 > deadline) throw error
        this.logger.warn(`Gemini ${model} ${error.status} (${error.message.replace(/\s+/g, ' ')}); retry ${attempt + 1}/${retries} in ${wait}ms`)
        await sleep(wait)
      }
    }
  }

  private async once(model: string, options: GenerateOptions, timeoutMs: number): Promise<GeminiContent | 'MALFORMED'> {
    const generationConfig: Record<string, unknown> = {
      thinkingConfig: { thinkingLevel: options.thinking ?? env.GEMINI_THINKING_LEVEL },
      ...(options.maxOutputTokens ? { maxOutputTokens: options.maxOutputTokens } : {}),
      ...(options.json ? { responseMimeType: 'application/json', responseSchema: options.json } : {}),
    }
    const body: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: options.system }] },
      contents: options.contents,
      generationConfig,
    }
    if (options.tools?.length) {
      body.tools = [{ functionDeclarations: options.tools }]
      body.toolConfig = { functionCallingConfig: { mode: options.toolMode ?? 'AUTO' } }
    }

    const started = Date.now()
    let res: Response
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      const timedOut = (error as Error).name === 'TimeoutError'
      throw new Retryable(timedOut ? `timed out after ${timeoutMs}ms` : (error as Error).message, timedOut ? 504 : 503)
    }

    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 500)
      if (isRetryableStatus(res.status)) {
        const message = /"message":\s*"([^"]*)/.exec(detail)?.[1] ?? detail
        throw new Retryable(message.slice(0, 160), res.status, res.headers.get('retry-after'))
      }
      // 400/403/404: bad request, key or model name. Not retryable; log the detail for operators.
      this.logger.error(`Gemini ${model} ${res.status}: ${detail}`)
      fail(HttpStatus.BAD_GATEWAY, 'AI_FAILED', 'Meri Assistant could not answer. Please try again.')
    }

    const data = (await res.json()) as GeminiResponse
    const usage = data.usageMetadata
    this.logger.log(
      `${options.label ?? 'gemini'} model=${model} ms=${Date.now() - started} in=${usage?.promptTokenCount ?? '?'} out=${usage?.candidatesTokenCount ?? '?'} think=${usage?.thoughtsTokenCount ?? 0}`,
    )

    const candidate = data.candidates?.[0]
    const reason = candidate?.finishReason
    if (reason === 'MALFORMED_FUNCTION_CALL' || reason === 'UNEXPECTED_TOOL_CALL') return 'MALFORMED'
    const content = candidate?.content
    if (!content?.parts?.length) {
      if (data.promptFeedback?.blockReason || reason === 'SAFETY' || reason === 'PROHIBITED_CONTENT') {
        fail(HttpStatus.UNPROCESSABLE_ENTITY, 'AI_BLOCKED', 'I can’t help with that one.')
      }
      throw new Retryable(`empty answer (${reason ?? 'no candidate'})`, 502)
    }
    return { role: 'model', parts: content.parts }
  }
}

export const textOf = (c: GeminiContent) =>
  c.parts
    .map((p) => ('text' in p && !(p as { thought?: boolean }).thought ? p.text : ''))
    .join('')
    .trim()

export const callsOf = (c: GeminiContent) =>
  c.parts.flatMap((p) => ('functionCall' in p ? [{ id: p.functionCall.id, name: p.functionCall.name, args: p.functionCall.args ?? {} }] : []))
