import assert from 'node:assert/strict'
import { test } from 'node:test'
import { daySchema } from '../../../src/common/time/day'
import { changedAtSchema, decide } from '../../../src/core/sync/sync'

const me = 'user-1'
const at = (iso: string) => new Date(iso)
const stored = (updatedAt: string, extra: { userId?: string; deletedAt?: Date | null } = {}) => ({
  userId: extra.userId ?? me,
  updatedAt: at(updatedAt),
  deletedAt: extra.deletedAt ?? null,
})

test('sync: new records are created; deleting one the server never had does nothing', () => {
  assert.equal(decide({ updatedAt: at('2026-01-01T10:00:00Z'), deleted: false }, undefined, me), 'create')
  assert.equal(decide({ updatedAt: at('2026-01-01T10:00:00Z'), deleted: true }, undefined, me), 'skip')
})

test('sync: the newer change wins; an equal or older one is ignored', () => {
  const current = stored('2026-01-01T10:00:00Z')
  assert.equal(decide({ updatedAt: at('2026-01-01T10:00:01Z'), deleted: false }, current, me), 'update')
  assert.equal(decide({ updatedAt: at('2026-01-01T10:00:00Z'), deleted: false }, current, me), 'skip')
  assert.equal(decide({ updatedAt: at('2026-01-01T09:00:00Z'), deleted: true }, current, me), 'skip')
})

test('sync: someone else’s record is never touched; a deletion is final unless the record can come back', () => {
  const theirs = stored('2026-01-01T10:00:00Z', { userId: 'user-2' })
  assert.equal(decide({ updatedAt: at('2026-02-01T10:00:00Z'), deleted: false }, theirs, me), 'skip')
  const gone = stored('2026-01-01T10:00:00Z', { deletedAt: at('2026-01-01T10:00:00Z') })
  assert.equal(decide({ updatedAt: at('2026-02-01T10:00:00Z'), deleted: false }, gone, me), 'skip')
  assert.equal(decide({ updatedAt: at('2026-02-01T10:00:00Z'), deleted: false }, gone, me, true), 'update')
})

test('sync: a phone clock set ahead is capped at the server’s time', () => {
  const capped = changedAtSchema.parse('2099-01-01T00:00:00Z')
  assert.ok(capped.getTime() <= Date.now())
  assert.equal(changedAtSchema.parse('2026-01-01T10:00:00+03:00').toISOString(), '2026-01-01T07:00:00.000Z')
  assert.equal(changedAtSchema.safeParse('yesterday').success, false)
})

test('day: real calendar days only', () => {
  assert.equal(daySchema.safeParse('2028-02-29').success, true)
  for (const day of ['2026-02-30', '2026-13-01', '26-01-01', '2026-1-1']) assert.equal(daySchema.safeParse(day).success, false, day)
})
