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
