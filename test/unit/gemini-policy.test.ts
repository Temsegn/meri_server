import assert from 'node:assert/strict'
import { describe, it, test } from 'node:test'
import { CircuitBreaker, hedge, backoffMs, boundedJson, claimsAction, detectLanguage, isRetryableStatus, sanitizeCalls } from '../../src/modules/assistant/providers/gemini/gemini.policy'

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
  for (const t of ["I've added a task to call mom at 7", 'I added it to your plan.', 'I\'ve also added "Drink water" to your habits!', 'I have now scheduled it.', 'Your expense has been recorded.', 'ለምሳ 250 ብር መዝግቤያለሁ።', 'ተግባሩ ተጨምሯል።']) assert.ok(claimsAction(t), t)
  for (const t of ['The capital of Ethiopia is Addis Ababa.', 'Do you want me to add it?', 'ውሃ መጠጣት ይጠቅማል።', 'Added sugar is bad for you.']) assert.ok(!claimsAction(t), t)
})

describe('hedge', () => {
  const later = <T>(ms: number, value: T, fail = false) =>
    new Promise<T>((res, rej) => setTimeout(() => (fail ? rej(value) : res(value)), ms))
  const transient = (e: unknown) => e !== 'final'

  it('returns the first answer when it is fast, without starting the second', async () => {
    let started = false
    const v = await hedge(later(5, 'a'), () => ((started = true), later(5, 'b')), 50, transient)
    assert.equal(v, 'a')
    assert.equal(started, false)
  })

  it('starts the second when the first is slow and takes whichever answers first', async () => {
    const reasons: string[] = []
    const v = await hedge(later(200, 'slow'), () => later(5, 'fast'), 20, transient, (r) => reasons.push(r))
    assert.equal(v, 'fast')
    assert.deepEqual(reasons, ['slow'])
  })

  it('starts the second right away when the first fails', async () => {
    const reasons: string[] = []
    const v = await hedge(later(5, 'x', true), () => later(5, 'ok'), 1000, transient, (r) => reasons.push(r))
    assert.equal(v, 'ok')
    assert.deepEqual(reasons, ['failed'])
  })

  it('keeps waiting for the first when only the second fails', async () => {
    const v = await hedge(later(60, 'late'), () => later(5, 'x', true), 10, transient)
    assert.equal(v, 'late')
  })

  it('rejects when both fail, and at once on a final error', async () => {
    await assert.rejects(hedge(later(5, 'e1', true), () => later(5, 'e2', true), 1000, transient), (e) => e === 'e2')
    let started = false
    await assert.rejects(hedge(later(5, 'final', true), () => ((started = true), later(5, 'b')), 1000, transient), (e) => e === 'final')
    assert.equal(started, false)
  })
})
