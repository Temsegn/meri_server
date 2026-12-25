import assert from 'node:assert/strict'
import { test } from 'node:test'
import { santimSchema } from '../../../src/common/money/etb'
import { addMonths, monthOf, monthSchema, toMonth } from '../../../src/common/time/day'

const iso = (date: Date) => date.toISOString()

test('addMonths: same time of day, months later; a missing day becomes the month’s last', () => {
  assert.equal(iso(addMonths(new Date('2026-01-15T09:30:00Z'), 6)), '2026-07-15T09:30:00.000Z')
  assert.equal(iso(addMonths(new Date('2026-08-31T12:00:00Z'), 6)), '2027-02-28T12:00:00.000Z')
  assert.equal(iso(addMonths(new Date('2027-08-31T12:00:00Z'), 6)), '2028-02-29T12:00:00.000Z', 'leap year')
  assert.equal(iso(addMonths(new Date('2026-12-31T23:59:59Z'), 12)), '2027-12-31T23:59:59.000Z')
})

test('month: Gregorian "YYYY-MM", stored as its first day', () => {
  for (const month of ['2026-01', '2026-12']) assert.equal(monthSchema.safeParse(month).success, true, month)
  for (const month of ['2026-13', '2026-00', '2026-1', '26-01']) assert.equal(monthSchema.safeParse(month).success, false, month)
  assert.equal(toMonth('2026-12').toISOString(), '2026-12-01T00:00:00.000Z')
  assert.equal(monthOf(toMonth('2026-02')), '2026-02')
})

test('santim: whole, positive amounts only', () => {
  assert.equal(santimSchema.safeParse(12_550).success, true)
  for (const amount of [0, -1, 12.5, 10_000_000_000_001]) assert.equal(santimSchema.safeParse(amount).success, false, String(amount))
})
