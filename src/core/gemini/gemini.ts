import { z } from 'zod'

const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models'
/** Waiting before the one retry, so a short overload has a moment to pass. */
const RETRY_DELAY_MS = 500

export type GeminiApp = { apiKey: string; model: string }
export type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } }
export type GeminiTool = { name: string; description: string; parametersJsonSchema: object }
export type GeminiRequest = {
  system: string
  contents: { role: 'user' | 'model'; parts: GeminiPart[] }[]
  /** The model must answer by calling these. */
  tools?: GeminiTool[]
  /** The model must answer with JSON of this shape. */
  jsonSchema?: object
  /** How much the model thinks first; unset is its own default (almost none for Flash-Lite). Thinking is paid as output. */
  thinking?: 'low' | 'medium'
  maxOutputTokens: number
  /** For each try; there are at most two. */
  timeoutMs: number
}
export type GeminiCall = { name: string; args: Record<string, unknown> }
/** `complete` is false when the answer was cut off (too long) or stopped early. */
export type GeminiAnswer = { text: string; calls: GeminiCall[]; complete: boolean; inputTokens: number; outputTokens: number }

/** Google refused the key, the model or the request: trying again won't help until the setup is fixed. */
export class GeminiRefused extends Error {}
/** Google answered without any content: the question or the answer was blocked, or nothing usable came back. */
export class GeminiNoAnswer extends Error {}

const answer = z.object({
  candidates: z
    .array(
      z.object({
        finishReason: z.string().optional(),
        content: z
          .object({
            parts: z
              .array(
                z.object({
                  text: z.string().optional(),
                  thought: z.boolean().optional(),
                  functionCall: z.object({ name: z.string(), args: z.record(z.unknown()).default({}) }).optional(),
                }),
              )
              .default([]),
          })
          .optional(),
      }),
    )
    .default([]),
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
  usageMetadata: z.object({ promptTokenCount: z.number().default(0), candidatesTokenCount: z.number().default(0), thoughtsTokenCount: z.number().default(0) }).optional(),
})

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Google Gemini's generateContent through Node's own fetch. This endpoint keeps no conversation at Google, so each
 * request carries all it needs. The key goes in a header, and errors name only the HTTP status: never the key, the
 * question or the answer.
 */
export function geminiClient(app: GeminiApp, request: typeof fetch = fetch, retryDelayMs = RETRY_DELAY_MS) {
  return {
    async generate({ system, contents, tools, jsonSchema, thinking, maxOutputTokens, timeoutMs }: GeminiRequest): Promise<GeminiAnswer> {
      const body = JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents,
        ...(tools ? { tools: [{ functionDeclarations: tools }], toolConfig: { functionCallingConfig: { mode: 'ANY' } } } : {}),
        generationConfig: { maxOutputTokens, ...(thinking ? { thinkingConfig: { thinkingLevel: thinking } } : {}), ...(jsonSchema ? { responseMimeType: 'application/json', responseJsonSchema: jsonSchema } : {}) },
      })
      const go = () =>
        request(`${BASE_URL}/${encodeURIComponent(app.model)}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': app.apiKey },
          body,
          signal: AbortSignal.timeout(timeoutMs),
        })
      // Retried once when Google or the network fails. Not when over the rate limit (429): that takes up to a minute.
      let res = await go().catch(() => null)
      if (!res || res.status >= 500) {
        await wait(retryDelayMs)
        res = await go()
      }
      if (res.status !== 429 && res.status >= 400 && res.status < 500) throw new GeminiRefused(`Gemini refused the request (HTTP ${res.status}).`)
      if (!res.ok) throw new Error(`Gemini answered HTTP ${res.status}${res.status === 429 ? ': over the rate limit of this key' : ''}.`)

      const parsed = answer.safeParse(await res.json().catch(() => null))
      if (!parsed.success) throw new Error('Gemini sent an answer this server doesn’t understand.')
      const { candidates, promptFeedback, usageMetadata } = parsed.data
      const finish = candidates[0]?.finishReason
      const parts = (candidates[0]?.content?.parts ?? []).filter((part) => !part.thought)
      const text = parts.map((part) => part.text ?? '').join('').trim()
      const calls = parts.flatMap((part) => (part.functionCall ? [part.functionCall] : []))
      if (!text && !calls.length) throw new GeminiNoAnswer(`Gemini gave no answer (${promptFeedback?.blockReason ?? finish ?? 'empty'}).`)
      return {
        text,
        calls,
        complete: finish === undefined || finish === 'STOP',
        inputTokens: usageMetadata?.promptTokenCount ?? 0,
        outputTokens: (usageMetadata?.candidatesTokenCount ?? 0) + (usageMetadata?.thoughtsTokenCount ?? 0),
      }
    },
  }
}

export type GeminiClient = ReturnType<typeof geminiClient>
