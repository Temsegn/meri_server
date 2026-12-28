import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApi, type TestApi } from '../../support/app'

let api: TestApi
before(async () => (api = await startApi()))
after(() => api.app.close())

test('health answers when the database is up', async () => {
  const res = await api.call('GET', '/health')
  assert.equal(res.status, 200)
  assert.deepEqual(res.data, { status: 'ok' })
  assert.match(res.headers.get('x-request-id') ?? '', /^[0-9a-f-]{36}$/)
})

test('unknown routes and broken JSON get the one error shape', async () => {
  const missing = await api.call('GET', '/nothing-here')
  assert.equal(missing.status, 404)
  assert.deepEqual(Object.keys(missing.data.error), ['code', 'message', 'requestId'])
  assert.equal(missing.data.error.code, 'NOT_FOUND')
  assert.equal(missing.data.error.requestId, missing.headers.get('x-request-id'))

  const broken = await api.call('POST', '/health', '{"not json')
  assert.equal(broken.status, 400)
  assert.equal(broken.data.error.code, 'BAD_REQUEST')
})

test('bodies over 100 kB are refused', async () => {
  const res = await api.call('POST', '/health', { padding: 'x'.repeat(110_000) })
  assert.equal(res.status, 413)
  assert.equal(res.data.error.code, 'PAYLOAD_TOO_LARGE')
})

test('security headers are set', async () => {
  const res = await api.call('GET', '/health')
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(res.headers.get('x-powered-by'), null)
})

test('live and ready checks', async () => {
  assert.deepEqual((await api.call('GET', '/health/live')).data, { status: 'ok' })
  assert.deepEqual((await api.call('GET', '/health/ready')).data, { status: 'ok' })
})

test('metrics: hidden without the token; route patterns, not raw paths; job backlog', async () => {
  assert.equal((await api.call('GET', '/metrics')).status, 404)
  assert.equal((await api.call('GET', '/metrics', undefined, 'wrong-token-wrong-token-wrong')).status, 404)
  await api.call('GET', '/health')
  await api.call('GET', '/nothing-here/123')
  const res = await api.call('GET', '/metrics', undefined, 'test-metrics-token-0123456789abcdef')
  assert.equal(res.status, 200)
  const text = String(res.data)
  assert.match(text, /meri_http_requests_total\{method="GET",route="\/api\/v1\/health",status="200"\} \d+/)
  assert.match(text, /meri_http_request_duration_seconds_bucket\{method="GET",route="\/api\/v1\/health",le="0\.1"\} \d+/)
  assert.match(text, /route="unmatched",status="404"/)
  assert.doesNotMatch(text, /nothing-here/)
  assert.match(text, /^meri_jobs_waiting \d+$/m)
  assert.match(text, /^meri_event_loop_delay_p99_seconds [\d.e-]+$/m)
})
