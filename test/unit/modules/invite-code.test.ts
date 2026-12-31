import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CODE_PATTERN, newInviteCode } from '../../../src/modules/rewards/constants/rewards.constants'
import { claimInviteSchema } from '../../../src/modules/rewards/dto/rewards.dto'

test('invite codes: a capital M and six random digits', () => {
  const codes = Array.from({ length: 2_000 }, newInviteCode)
  for (const code of codes) assert.match(code, CODE_PATTERN)
  assert.ok(new Set(codes).size > 1_990, 'random, so they rarely repeat')
  assert.ok(codes.some((c) => c.startsWith('M0')), 'leading zeros are kept')
})

test('invite codes: a small m and spaces are fine as typed; anything else is refused', () => {
  assert.equal(claimInviteSchema.parse({ code: ' m482915 ' }).code, 'M482915')
  for (const code of ['ABC2345', 'M12345', 'M1234567', 'N482915', 'M48291A', ''])
    assert.equal(claimInviteSchema.safeParse({ code }).success, false, code)
})
