import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AccessCache } from '../../../src/core/access/access-cache'

test('remembers a session only for its own user, and forgets on request', () => {
  const cache = new AccessCache()
  cache.set('s1', 'u1', 'USER')
  cache.set('s2', 'u1', 'USER')
  cache.set('s3', 'u2', 'SUPER_ADMIN')
  assert.equal(cache.get('s1', 'u1'), 'USER')
  assert.equal(cache.get('s1', 'u2'), undefined, 'a token for another user never matches')
  cache.forgetSession('s2')
  assert.equal(cache.get('s2', 'u1'), undefined)
  cache.forgetUser('u1')
  assert.equal(cache.get('s1', 'u1'), undefined)
  assert.equal(cache.get('s3', 'u2'), 'SUPER_ADMIN')
})

test('entries expire', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 })
  const cache = new AccessCache()
  cache.set('s1', 'u1', 'USER')
  t.mock.timers.tick(9_000)
  assert.equal(cache.get('s1', 'u1'), 'USER')
  t.mock.timers.tick(2_000)
  assert.equal(cache.get('s1', 'u1'), undefined)
})
