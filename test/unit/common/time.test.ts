import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addMonths } from '../../../src/common/time/day'

const iso = (date: Date) => date.toISOString()

test('addMonths: same time of day, months later; a missing day becomes the month’s last', () => {
  assert.equal(iso(addMonths(new Date('2026-01-15T09:30:00Z'), 6)), '2026-07-15T09:30:00.000Z')
  assert.equal(iso(addMonths(new Date('2026-08-31T12:00:00Z'), 6)), '2027-02-28T12:00:00.000Z')
  assert.equal(iso(addMonths(new Date('2027-08-31T12:00:00Z'), 6)), '2028-02-29T12:00:00.000Z', 'leap year')
  assert.equal(iso(addMonths(new Date('2026-12-31T23:59:59Z'), 12)), '2027-12-31T23:59:59.000Z')
})
