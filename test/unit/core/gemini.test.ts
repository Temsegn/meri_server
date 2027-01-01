import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GeminiNoAnswer, GeminiRefused, geminiClient } from '../../../src/core/gemini/gemini'

const KEY = 'secret-gemini-key'
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const said = (parts: unknown[], finishReason = 'STOP') => json(200, { candidates: [{ content: { parts }, finishReason }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 4, thoughtsTokenCount: 2 } })
/** A fake Gemini: each call takes the next answer (or throws it). */
const gemini = (...answers: (Response | Error)[]) => {
  const calls: { url: string; init: RequestInit }[] = []
  const request = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const next = answers.shift()
    if (!next || next instanceof Error) throw next ?? new Error('no answer left')
    return next
  }) as typeof fetch
  return { calls, client: geminiClient({ apiKey: KEY, model: 'gemini-3.5-flash-lite' }, request, 0) }
}
const ask = { system: 'You are Meri.', contents: [{ role: 'user' as const, parts: [{ text: 'hello' }] }], maxOutputTokens: 100, timeoutMs: 1_000 }

test('gemini: the key goes in a header only, and tools must be called', async () => {
  const { calls, client } = gemini(said([{ functionCall: { name: 'reply', args: { text: 'Hi' } } }, { functionCall: { name: 'open_page' } }]))
  const answer = await client.generate({ ...ask, tools: [{ name: 'reply', description: 'Say', parametersJsonSchema: {} }] })
  assert.deepEqual(answer, { text: '', calls: [{ name: 'reply', args: { text: 'Hi' } }, { name: 'open_page', args: {} }], complete: true, inputTokens: 10, outputTokens: 6 })
  assert.equal(calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent')
  assert.equal((calls[0].init.headers as Record<string, string>)['x-goog-api-key'], KEY)
  assert.ok(!String(calls[0].init.body).includes(KEY))
  assert.equal(JSON.parse(String(calls[0].init.body)).toolConfig.functionCallingConfig.mode, 'ANY')
})

test('gemini: text is joined without the model’s thoughts, and a cut-off answer is marked', async () => {
  const answer = await gemini(said([{ text: 'hidden', thought: true }, { text: 'One ' }, { text: 'two' }], 'MAX_TOKENS')).client.generate(ask)
  assert.equal(answer.text, 'One two')
  assert.equal(answer.complete, false)
})

test('gemini: a failure at Google or on the network is retried once', async () => {
  for (const failure of [json(503, {}), new Error('network')]) {
    const { calls, client } = gemini(failure, said([{ text: 'ok' }]))
    assert.equal((await client.generate(ask)).text, 'ok')
    assert.equal(calls.length, 2)
  }
  const down = gemini(json(500, {}), json(500, {}))
  await assert.rejects(down.client.generate(ask), /HTTP 500/)
})

test('gemini: over the rate limit fails at once, and isn’t a setup problem', async () => {
  const { calls, client } = gemini(json(429, {}))
  await assert.rejects(client.generate(ask), (error: Error) => !(error instanceof GeminiRefused) && /HTTP 429/.test(error.message))
  assert.equal(calls.length, 1)
})

test('gemini: a refused key isn’t retried, and no error holds the key or Google’s text', async () => {
  const { calls, client } = gemini(json(403, { error: { message: `bad key ${KEY}` } }))
  await assert.rejects(client.generate(ask), (error: Error) => error instanceof GeminiRefused && !error.message.includes(KEY) && !error.message.includes('bad key'))
  assert.equal(calls.length, 1)
})

test('gemini: a blocked or empty answer is “no answer”', async () => {
  await assert.rejects(gemini(json(200, { promptFeedback: { blockReason: 'SAFETY' } })).client.generate(ask), GeminiNoAnswer)
  await assert.rejects(gemini(json(200, { candidates: [{ finishReason: 'SAFETY' }] })).client.generate(ask), GeminiNoAnswer)
})
