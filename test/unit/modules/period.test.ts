import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PERIODS, windowOf } from '../../../src/modules/admin/constants/period'

const DAY = 86_400_000
const at = (text: string) => Date.parse(`${text}+03:00`)
const now = at('2027-01-02T09:50:00')

test('days begin at midnight in Addis Ababa; one day is cut by hour', () => {
  const today = windowOf('1', now, at('2026-01-01T00:00:00'))
  assert.deepEqual(today, { today: at('2027-01-02T00:00:00'), start: at('2027-01-02T00:00:00'), first: at('2027-01-02T00:00:00'), step: 3_600_000, points: 10, before: [at('2027-01-01T00:00:00'), now - DAY] })
  assert.equal(windowOf('1', at('2027-01-02T01:00:00'), 0).today, at('2027-01-02T00:00:00'), 'still the day before in UTC')
})

test('longer periods end today and are cut by day, week or 4 weeks', () => {
  const end = at('2027-01-03T00:00:00')
  const steps = { '7': [DAY, 7], '30': [DAY, 30], '91': [7 * DAY, 13], '182': [7 * DAY, 26], '364': [28 * DAY, 13] } as const
  for (const [period, [step, points]] of Object.entries(steps)) {
    const window = windowOf(period as (typeof PERIODS)[number], now, 0)
    assert.deepEqual([window.step, window.points, window.first + step * points, window.start], [step, points, end, end - Number(period) * DAY], period)
  }
})

test('all starts with the first day; a period is compared only when there is as much before it', () => {
  const oldest = at('2026-12-20T15:00:00')
  const all = windowOf('all', now, oldest)
  assert.deepEqual([all.start, all.points, all.before], [at('2026-12-20T00:00:00'), 14, null])
  assert.ok(windowOf('1', now, oldest).before)
  assert.equal(windowOf('30', now, oldest).before, null)
  assert.equal(windowOf('all', now, now).points, 10, 'a new server: today by hour')
})
