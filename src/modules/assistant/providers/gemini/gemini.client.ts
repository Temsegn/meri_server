import { HttpStatus, Injectable, Logger } from '@nestjs/common'
import { setTimeout as sleep } from 'node:timers/promises'
import { env } from '../../../../core/config/env'
import { fail } from '../../../../common/utils/errors'
import { CircuitBreaker, backoffMs, hedge, isRetryableStatus } from './gemini.policy'

/**
 * Parts are kept exactly as Gemini returns them. Gemini 3 attaches a `thoughtSignature` to parts
 * (often on functionCall parts) that must be sent back unchanged in the next turn, so never rebuild them.
 */
export type GeminiPart =
  | { text: string; thoughtSignature?: string }
  | { functionCall: { id?: string; name: string; args?: Record<string, unknown> }; thoughtSignature?: string }
  | { functionResponse: { id?: string; name: string; response: Record<string, unknown> } }
  | { inlineData: { mimeType: string; data: string } }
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
  /** Main model for this call instead of GEMINI_MODEL (GEMINI_MODEL then becomes its fallback). */
  model?: string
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
 * timeouts, retries with backoff + jitter on transient failures, a fallback model raced against a slow main one,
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
    const models = (options.model ? [options.model, env.GEMINI_MODEL] : [env.GEMINI_MODEL, env.GEMINI_FALLBACK_MODEL]).filter(
      (m, i, all) => m && all.indexOf(m) === i,
    )
    const deadline = Math.min(options.deadlineAt ?? Infinity, Date.now() + env.GEMINI_DEADLINE_MS)
    // Skip a model whose breaker is open, unless it's the only one left.
    const [primary, fallback] = models.filter((m, i) => i === models.length - 1 || this.breaker(m).allow())
    // Cancels whichever request is still running once one has answered.
    const stop = new AbortController()

    const attempt = (model: string, retries: number, timeoutMs: number) =>
      this.withRetries(model, options, retries, deadline, timeoutMs, stop.signal).then(
        (answer) => {
          this.breaker(model).success()
          return answer
        },
        (error: unknown) => {
          // A cancelled loser says nothing about the model. An answer we can't use (a safety block,
          // a bad request) means the model is reachable, so only transient failures count against it.
          if (!stop.signal.aborted) {
            if (error instanceof Retryable) this.breaker(model).failure()
            else this.breaker(model).success()
          }
          throw error
        },
      )

    try {
      if (!fallback) return await attempt(primary, env.GEMINI_MAX_RETRIES, env.GEMINI_TIMEOUT_MS)
      // Gemini sometimes stalls a request for 15s+ that normally takes 2s. Rather than wait for the timeout,
      // race the fallback against it once the main model is slow, and keep the first answer.
      return await hedge(
        attempt(primary, 1, env.GEMINI_ATTEMPT_TIMEOUT_MS),
        () => attempt(fallback, env.GEMINI_MAX_RETRIES, env.GEMINI_TIMEOUT_MS),
        env.GEMINI_HEDGE_MS,
        (error) => error instanceof Retryable,
        (why) => this.logger.warn(`Gemini ${primary} ${why === 'slow' ? `slow (>${env.GEMINI_HEDGE_MS}ms)` : 'failed'}; racing ${fallback}`),
      )
    } catch (error) {
      if (!(error instanceof Retryable)) throw error
      if (error.status === 429) fail(HttpStatus.TOO_MANY_REQUESTS, 'AI_BUSY', 'Meri Assistant is busy right now. Try again in a minute.')
      return fail(HttpStatus.BAD_GATEWAY, 'AI_FAILED', 'Meri Assistant could not be reached. Please try again.')
    } finally {
      stop.abort()
    }
  }

  private async withRetries(
    model: string,
    options: GenerateOptions,
    retries: number,
    deadline: number,
    attemptTimeout: number,
    signal: AbortSignal,
  ): Promise<GeminiContent> {
    let malformedRetried = false
    for (let attempt = 0; ; attempt++) {
      const remaining = deadline - Date.now()
      if (remaining < 3_000) throw new Retryable('out of time', 504)
      try {
        const result = await this.once(model, options, Math.min(attemptTimeout, remaining), signal)
        if (result === 'MALFORMED' && !malformedRetried) {
          malformedRetried = true
          attempt--
          continue
        }
        if (result === 'MALFORMED') fail(HttpStatus.BAD_GATEWAY, 'AI_FAILED', 'Meri Assistant got confused by that request. Please rephrase it.')
        return result
      } catch (error) {
        if (signal.aborted || !(error instanceof Retryable) || attempt >= retries) throw error
        const wait = backoffMs(attempt, error.retryAfter)
        if (Date.now() + wait + 3_000 > deadline) throw error
        this.logger.warn(`Gemini ${model} ${error.status} (${error.message.replace(/\s+/g, ' ')}); retry ${attempt + 1}/${retries} in ${wait}ms`)
        await sleep(wait, undefined, { signal }).catch(() => {})
        if (signal.aborted) throw error
      }
    }
  }

  private async once(model: string, options: GenerateOptions, timeoutMs: number, signal: AbortSignal): Promise<GeminiContent | 'MALFORMED'> {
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
        signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), signal]),
      })
    } catch (error) {
      const timedOut = (error as Error).name === 'TimeoutError'
      // Node's fetch hides the network cause ("fetch failed"); log it so stalls are diagnosable.
      const cause = ((error as Error).cause as Error | undefined)?.message
      throw new Retryable(timedOut ? `timed out after ${timeoutMs}ms` : `${(error as Error).message}${cause ? `: ${cause}` : ''}`, timedOut ? 504 : 503)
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
