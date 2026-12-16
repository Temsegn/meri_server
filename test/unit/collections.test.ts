import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { appCollections } from '../../src/modules/synchronization/handlers/app-collections'
import { CollectionRegistry } from '../../src/modules/synchronization/handlers/collection-registry'
import { habitsCollections } from '../../src/modules/productivity/habits/habits.collections'
import { streakOf } from '../../src/modules/productivity/habits/habits.controller'
import { notesCollections } from '../../src/modules/productivity/notes/notes.collections'
import { plansCollections } from '../../src/modules/productivity/plans/plans.collections'
import { tasksCollections } from '../../src/modules/productivity/tasks/tasks.collections'
import { contactsCollections } from '../../src/modules/personal/contacts/contacts.collections'
import { upcomingBirthdays } from '../../src/modules/personal/contacts/contacts.controller'
import { financeCollections } from '../../src/modules/personal/finance/finance.collections'
import { PersonalFinanceService } from '../../src/modules/personal/finance/finance.service'
import { foodCollections } from '../../src/modules/personal/food/food.collections'
import { memoryCollections } from '../../src/modules/personal/memory/memory.collections'
import { vaultCollections } from '../../src/modules/personal/vault/vault.collections'
import { filesCollections } from '../../src/modules/storage/files/files.collections'
import type { SyncService } from '../../src/modules/synchronization/sync/sync.service'

function registry() {
  const r = new CollectionRegistry()
  r.register(
    ...appCollections,
    ...habitsCollections,
    ...tasksCollections,
    ...plansCollections,
    ...notesCollections,
    ...financeCollections,
    ...foodCollections,
    ...memoryCollections,
    ...vaultCollections,
    ...contactsCollections,
    ...filesCollections,
  )
  return r
}

/** Every record the real app produced from its sample data (exported by mobile_app, see fixtures/). */
const appRecords = JSON.parse(readFileSync(join(__dirname, '../fixtures/app-records.json'), 'utf8')) as { collection: string; key: string; data: unknown }[]
const rec = (collection: string, key: string, data: unknown) => ({ collection, key, data, deleted: false })

describe('collection rules', () => {
  const r = registry()

  it('accepts every record the app produces', () => {
    const failures = appRecords.map((x) => ({ id: `${x.collection}/${x.key}`, reason: r.check({ ...x, deleted: false }) })).filter((f) => f.reason)
    assert.deepEqual(failures, [])
    assert.ok(appRecords.length > 250)
  })

  it('accepts the files and reviews shapes the app writes', () => {
    assert.equal(r.check(rec('files', 'f1', { id: 'f1', name: 'cv.pdf', type: 'application/pdf', size: 1200, folder: 'Docs', createdAt: '2026-12-01T10:00:00Z' })), null)
    assert.equal(r.check(rec('reviews', '2026-12-15', { date: '2026-12-15', completed: 'a', missed: '', wentWell: 'b', improve: '' })), null)
    assert.equal(r.check(rec('budgets', 'b1', { id: 'b1', category: 'Food', amount: 3000, month: 12, year: 2026, type: 'oneTime' })), null)
  })

  it('refuses values that would crash the app on other devices', () => {
    assert.match(r.check(rec('tasks', 't1', { id: 't1', title: 'Gym', date: '2026-12-15', priority: 'urgent' }))!, /priority/)
    assert.match(r.check(rec('transactions', 'x', { id: 'x', type: 'gift', amount: 5, category: 'Other', date: '2026-12-01' }))!, /type/)
    assert.match(r.check(rec('habits', 'h', { id: 'h', name: 'Read', kind: 'bad' }))!, /kind/)
    assert.match(r.check(rec('mealPlan', '2026-12-15', { brunch: { foodId: 'f1' } }))!, /brunch|Invalid/)
  })

  it('refuses bad keys, sizes, dates and money', () => {
    assert.match(r.check(rec('habits', 'h1', { id: 'other', name: 'Read' }))!, /match the item id/)
    assert.match(r.check(rec('water', 'today', 5))!, /date/)
    assert.match(r.check(rec('tasks', 't', { id: 't', title: 'x', date: '2026-02-30x' }))!, /date/)
    assert.match(r.check(rec('transactions', 'x', { id: 'x', type: 'expense', amount: -5, category: 'Food', date: '2026-12-01' }))!, /amount/)
    assert.match(r.check(rec('notes', 'n', { id: 'n', title: 't', content: 'x'.repeat(600_000) }))!, /Too large/)
    assert.match(r.check(rec('teleport', 'x', {}))!, /Unknown collection/)
    assert.match(r.check(rec('meta', 'secrets', {}))!, /Unknown collection "meta\/secrets"/)
  })

  it('keeps unknown fields from newer app versions', () => {
    assert.equal(r.check(rec('habits', 'h', { id: 'h', name: 'Read', colour: 'blue' })), null)
  })

  it('accepts deletions of known collections without data', () => {
    assert.equal(r.check({ collection: 'notes', key: 'n1', deleted: true }), null)
    assert.match(r.check({ collection: 'nope', key: 'n1', deleted: true })!, /Unknown/)
  })

  it('only ever stores the encrypted vault envelope (zero-knowledge)', () => {
    const envelope = { v: 1, kdf: 'PBKDF2-SHA256', iterations: 310000, salt: 'c2FsdA==', iv: 'aXY=', data: 'Y2lwaGVy' }
    assert.equal(r.check(rec('meta', 'vault', envelope)), null)
    assert.ok(r.check(rec('meta', 'vault', { ...envelope, entries: [{ site: 'gmail', password: 'hunter2' }] })))
    assert.ok(r.check(rec('meta', 'vault', [{ name: 'gmail', password: 'hunter2' }])))
    assert.ok(r.check(rec('meta', 'vault', { ...envelope, data: 'not base64 at all!' })))
    assert.ok(r.check(rec('meta', 'vault', { ...envelope, iterations: 1000 })))
  })

  it('refuses registering one collection twice', () => {
    assert.throws(() => registry().register(...memoryCollections), /registered twice/)
  })
})

describe('feature helpers', () => {
  it('habit streak counts consecutive days up to today (or yesterday)', () => {
    const today = new Date('2026-12-16T09:00:00Z')
    assert.equal(streakOf({ log: { '2026-12-16': 1, '2026-12-15': 2, '2026-12-14': 1, '2026-12-12': 1 } }, today), 3)
    assert.equal(streakOf({ log: { '2026-12-15': 1, '2026-12-14': 1 } }, today), 2)
    assert.equal(streakOf({ log: { '2026-12-13': 1 } }, today), 0)
    assert.equal(streakOf({}, today), 0)
  })

  it('upcoming birthdays wrap around the new year', () => {
    const list = upcomingBirthdays([{ birthday: '1990-01-05' }, { birthday: '1990-12-20' }, { birthday: '1990-06-01' }], new Date('2026-12-16T00:00:00Z'))
    assert.deepEqual(
      list.map((b) => b.inDays),
      [4, 20],
    )
  })

  it('finance summary totals exactly to the cent and tracks budgets', async () => {
    const data: Record<string, unknown[]> = {
      transactions: [
        { id: 'a', type: 'income', amount: 1000.1, category: 'Salary', date: '2026-12-01' },
        { id: 'b', type: 'expense', amount: 0.1, category: 'Food', date: '2026-12-02' },
        { id: 'c', type: 'expense', amount: 0.2, category: 'Food', date: '2026-12-31' },
        { id: 'd', type: 'expense', amount: 999, category: 'Food', date: '2026-11-30' },
      ],
      budgets: [{ id: 'bf', category: 'Food', amount: 1, month: 12, year: 2026, type: 'oneTime' }],
      loans: [
        { id: 'l1', direction: 'lent', person: 'Abel', amount: 500, date: '2026-12-01', payments: [{ id: 'p', amount: 500, date: '2026-12-05' }] },
        { id: 'l2', direction: 'lent', person: 'Sara', amount: 300, date: '2026-12-01', dueDate: '2026-12-20', payments: [{ id: 'p', amount: 100.5, date: '2026-12-05' }] },
      ],
    }
    const sync = { live: async (_u: string, c: string) => (data[c] ?? []).map((d) => ({ key: (d as { id: string }).id, data: d })) } as unknown as SyncService
    const finance = new PersonalFinanceService(sync)
    const s = await finance.summary('u', '2026-12')
    assert.equal(s.income, 1000.1)
    assert.equal(s.expense, 0.3)
    assert.equal(s.net, 999.8)
    assert.deepEqual(s.budgets.map((b) => [b.spent, b.remaining]), [[0.3, 0.7]])
    const loans = await finance.loans('u')
    assert.deepEqual(loans.map((l) => [l.id, l.remaining]), [['l2', 199.5], ['l1', 0]])
  })
})
