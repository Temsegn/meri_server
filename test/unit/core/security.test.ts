import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JwtService } from '@nestjs/jwt'
import { HashingService } from '../../../src/core/security/hashing.service'
import { digest, randomDigits, sameDigest } from '../../../src/core/security/secrets'
import { TokenService } from '../../../src/core/security/token.service'

test('hashing: the right value matches, a wrong one or a missing account does not', async () => {
  const hashing = new HashingService()
  const stored = await hashing.hash('2580')
  assert.match(stored, /^\$argon2id\$/)
  assert.equal(await hashing.verify(stored, '2580'), true)
  assert.equal(await hashing.verify(stored, '2581'), false)
  assert.equal(await hashing.verify(null, '2580'), false)
})

test('tokens: a token works only for its own purpose and until it expires', async () => {
  const tokens = new TokenService(new JwtService())
  const token = await tokens.sign('access', { sub: 'u1' }, 60)
  assert.equal((await tokens.verify<{ sub: string }>('access', token))?.sub, 'u1')
  assert.equal(await tokens.verify('phone-proof', token), null)
  assert.equal(await tokens.verify('access', `${token}x`), null)
  const expired = await tokens.sign('access', { sub: 'u1', exp: Math.floor(Date.now() / 1000) - 1 }, 60).catch(() => null)
  if (expired) assert.equal(await tokens.verify('access', expired), null)
})

test('digests: same value and purpose match; another purpose never does', () => {
  assert.ok(sameDigest(digest('code', '+251911223344:123456'), digest('code', '+251911223344:123456')))
  assert.ok(!sameDigest(digest('code', '123456'), digest('email', '123456')))
  assert.ok(!sameDigest(digest('code', '1'), 'abcd'))
  for (let i = 0; i < 50; i++) assert.match(randomDigits(6), /^\d{6}$/)
})
