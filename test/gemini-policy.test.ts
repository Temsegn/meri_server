import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CircuitBreaker, backoffMs, boundedJson, claimsAction, detectLanguage, isRetryableStatus, sanitizeCalls } from '../src/assistant/gemini.policy'

test('retries only transient Gemini statuses', () => {
  for (const s of [408, 429, 500, 502, 503, 504]) assert.ok(isRetryableStatus(s), String(s))
  for (const s of [400, 401, 403, 404, 422]) assert.ok(!isRetryableStatus(s), String(s))
})

test('backoff grows, is capped, and honours a sane Retry-After', () => {
  assert.equal(backoffMs(0, null, () => 0), 250)
  assert.equal(backoffMs(3, null, () => 1), 250 + 4000)
  assert.equal(backoffMs(10, null, () => 1), 250 + 8000)
  assert.equal(backoffMs(0, '2'), 2000)
  assert.equal(backoffMs(0, '3600', () => 0), 250, 'absurd Retry-After is ignored')
})

test('sanitizeCalls drops unknown tools, bad args and duplicates, and caps the count', () => {
  const allowed = new Set(['create_task'])
  const out = sanitizeCalls(
    [
      { name: 'create_task', args: { title: 'Gym' } },
      { name: 'create_task', args: { title: 'Gym' } },
      { name: 'rm_rf', args: {} },
      { name: 'create_task', args: [] as unknown as Record<string, unknown> },
    ],
    allowed,
  )
  assert.deepEqual(out, [{ name: 'create_task', args: { title: 'Gym' } }, { name: 'create_task', args: {} }])
  const many = Array.from({ length: 40 }, (_, i) => ({ name: 'create_task', args: { title: `t${i}` } }))
  assert.equal(sanitizeCalls(many, allowed, 25).length, 25)
})

test('detectLanguage spots Amharic script, even mixed with English words', () => {
  assert.equal(detectLanguage('ነገ ጠዋት 6 ሰዓት ጂም ጨምር'), 'am')
  assert.equal(detectLanguage('ለ Abel 500 ብር አበደርኩት'), 'am')
  assert.equal(detectLanguage('Add a task to call mom at 7pm'), 'en')
  assert.equal(detectLanguage('42'), 'en')
})

test('boundedJson trims the biggest lists until the context fits', () => {
  const ctx = { name: 'x', notes: Array.from({ length: 500 }, (_, i) => ({ id: i, text: 'lorem ipsum '.repeat(20) })), foods: [1, 2] }
  const json = boundedJson(ctx, 20_000)
  assert.ok(json.length <= 20_000)
  const parsed = JSON.parse(json)
  assert.equal(parsed.name, 'x')
  assert.deepEqual(parsed.foods, [1, 2])
  assert.ok(parsed.notes.length < 500 && parsed.notes.length > 0)
})

test('circuit breaker opens after repeated failures, then lets one trial through', () => {
  let now = 0
  const b = new CircuitBreaker(2, 1_000, () => now)
  assert.ok(b.allow())
  b.failure()
  assert.ok(b.allow())
  b.failure()
  assert.ok(b.open)
  assert.ok(!b.allow(), 'open: skip the model')
  now = 1_500
  assert.ok(b.allow(), 'half-open: one trial')
  assert.ok(!b.allow(), 'only one trial at a time')
  b.success()
  assert.ok(b.allow() && !b.open)
})

test('claimsAction catches "done" replies that should have called a tool', () => {
  for (const t of ["I've added a task to call mom at 7", 'I added it to your plan.', 'Your expense has been recorded.', 'ለምሳ 250 ብር መዝግቤያለሁ።', 'ተግባሩ ተጨምሯል።']) assert.ok(claimsAction(t), t)
  for (const t of ['The capital of Ethiopia is Addis Ababa.', 'Do you want me to add it?', 'ውሃ መጠጣት ይጠቅማል።', 'Added sugar is bad for you.']) assert.ok(!claimsAction(t), t)
})
