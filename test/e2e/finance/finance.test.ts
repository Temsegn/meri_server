import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { PruneDeletedFinanceJob } from '../../../src/modules/finance/jobs/prune-deleted-finance.job'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
})
after(() => api.app.close())

type Changes = { transactions?: unknown[]; loans?: unknown[]; payments?: unknown[]; budgets?: unknown[]; categories?: unknown }
const push = (token: string, changes: Changes) => api.call('POST', '/finance/changes', changes, token)
const pull = (token: string, since = 0) => api.call('GET', `/finance/changes?since=${since}`, undefined, token)
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const base = <T extends Record<string, unknown>>(fields: T) => ({ id: randomUUID(), deleted: false, updatedAt: minutesAgo(10), ...fields })
const transaction = (fields: Record<string, unknown> = {}) =>
  base({ type: 'expense', amount: 12_550, category: 'Food', date: '2026-12-24', description: 'Lunch', note: 'With Abebe', method: 'mobile', ...fields })
const loan = (fields: Record<string, unknown> = {}) =>
  base({ direction: 'lent', person: 'Kebede', contact: '0911223344', amount: 500_000, date: '2026-12-01', dueDate: '2027-01-01', method: 'cash', note: 'For rent', ...fields })
const payment = (loanId: string, fields: Record<string, unknown> = {}) => base({ loanId, amount: 100_000, date: '2026-12-20', method: 'bank', note: 'First part', ...fields })
const budget = (fields: Record<string, unknown> = {}) => base({ category: 'Food', amount: 300_000, month: '2026-12', type: 'progressive', ...fields })

async function twoPhones() {
  const first = await helpers.register(undefined, '258036', 'Phone A')
  const second = await helpers.signIn(first.email, first.pin, 'Phone B')
  return { userId: first.user.id, a: first.accessToken, b: second.accessToken }
}

test('finance: every kind of record reaches the other phone; amounts stay exact santim', async () => {
  const { a, b } = await twoPhones()
  assert.deepEqual((await pull(b)).data, { transactions: [], loans: [], payments: [], budgets: [], categories: null, since: 0, more: false })

  const lunch = transaction()
  const { note: _, ...salary } = transaction({ type: 'income', amount: 9_999_999_999_99, category: 'Salary', description: '' })
  const rent = loan()
  const part = payment(rent.id)
  const food = budget()
  const categories = { updatedAt: minutesAgo(5), income: ['Salary', 'Side job'], expense: ['Food', 'Taxi'] }
  assert.equal((await push(a, { transactions: [lunch, salary], loans: [rent], payments: [part], budgets: [food], categories })).status, 204)

  const page = (await pull(b)).data
  assert.deepEqual(page.transactions, [lunch, { ...salary, note: null }])
  assert.deepEqual(page.loans, [rent])
  assert.deepEqual(page.payments, [part])
  assert.deepEqual(page.budgets, [food])
  assert.deepEqual(page.categories, { ...categories, updatedAt: page.categories.updatedAt })
  assert.deepEqual((await pull(b, page.since)).data.categories, null, 'unchanged categories aren’t sent again')
})

test('finance: payments made on two phones are both kept; deleting the loan removes its payments everywhere', async () => {
  const { a, b } = await twoPhones()
  const rent = loan()
  await push(a, { loans: [rent] })
  await push(a, { payments: [payment(rent.id, { amount: 100_000 })] })
  await push(b, { payments: [payment(rent.id, { amount: 50_000 })] })
  const { payments, since } = (await pull(a)).data
  assert.deepEqual(payments.map((p: { amount: number }) => p.amount).sort(), [100_000, 50_000].sort())

  await push(b, { loans: [{ id: rent.id, deleted: true, updatedAt: minutesAgo(1) }] })
  const after = (await pull(a, since)).data
  assert.equal(after.loans[0].deleted, true)
  assert.equal(after.payments.length, 2)
  assert.ok(after.payments.every((p: { deleted: boolean }) => p.deleted))

  await push(a, { payments: [payment(rent.id)] })
  assert.deepEqual((await pull(a, after.since)).data.payments, [], 'no new payments on a deleted loan')
})

test('finance: the newer change wins, for records and for category names', async () => {
  const { a, b } = await twoPhones()
  const lunch = transaction()
  await push(a, { transactions: [lunch], categories: { updatedAt: minutesAgo(9), income: ['Salary'], expense: ['Food'] } })
  await push(b, { transactions: [{ ...lunch, amount: 20_000, updatedAt: minutesAgo(2) }], categories: { updatedAt: minutesAgo(2), income: ['Salary'], expense: ['Food', 'Taxi'] } })
  await push(a, { transactions: [{ ...lunch, amount: 1, updatedAt: minutesAgo(5) }], categories: { updatedAt: minutesAgo(5), income: [], expense: [] } })
  const page = (await pull(a)).data
  assert.equal(page.transactions[0].amount, 20_000)
  assert.deepEqual(page.categories.expense, ['Food', 'Taxi'])
})

test('finance: another user’s records are never shown or changed; their loans can’t take payments', async () => {
  const owner = await twoPhones()
  const stranger = await helpers.register()
  const rent = loan()
  const lunch = transaction()
  await push(owner.a, { loans: [rent], transactions: [lunch] })
  await push(stranger.accessToken, {
    transactions: [{ ...lunch, amount: 1, updatedAt: minutesAgo(1) }],
    loans: [{ id: rent.id, deleted: true, updatedAt: minutesAgo(1) }],
    payments: [payment(rent.id)],
  })
  const theirs = (await pull(stranger.accessToken)).data
  assert.deepEqual([theirs.transactions, theirs.loans, theirs.payments], [[], [], []])
  const mine = (await pull(owner.a)).data
  assert.equal(mine.transactions[0].amount, lunch.amount)
  assert.equal(mine.loans[0].deleted, false)
  assert.deepEqual(mine.payments, [])
})

test('finance: old deletions are removed after 90 days; a phone away longer must download everything again', async () => {
  const { userId, a } = await twoPhones()
  const rent = loan()
  await push(a, { loans: [rent], payments: [payment(rent.id)] })
  const { since } = (await pull(a)).data
  await push(a, { loans: [{ id: rent.id, deleted: true, updatedAt: minutesAgo(1) }] })
  const old = new Date(Date.now() - 91 * 86_400_000)
  await prisma.loan.update({ where: { id: rent.id }, data: { deletedAt: old } })
  await prisma.loanPayment.updateMany({ where: { loanId: rent.id }, data: { deletedAt: old } })
  await provider(api, 'modules/finance/jobs/prune-deleted-finance.job', PruneDeletedFinanceJob).run()
  assert.equal(await prisma.loan.count({ where: { userId } }), 0)
  assert.equal(await prisma.loanPayment.count({ where: { userId } }), 0)
  assert.equal(errorCode(await pull(a, since)), 'RESYNC_REQUIRED')
})

test('finance: every field is checked; at most 100 changes a push; signed in only', async () => {
  const { a } = await twoPhones()
  const bad: Changes[] = [
    { transactions: [transaction({ amount: 12.5 })] },
    { transactions: [transaction({ amount: 0 })] },
    { transactions: [transaction({ type: 'gift' })] },
    { transactions: [transaction({ method: 'card' })] },
    { loans: [loan({ dueDate: '2027-02-30' })] },
    { payments: [payment('not-a-loan')] },
    { budgets: [budget({ month: '2026-13' })] },
    { categories: { updatedAt: minutesAgo(1), income: ['Food', 'food'], expense: [] } },
  ]
  for (const body of bad) assert.equal(errorCode(await push(a, body)), 'VALIDATION', JSON.stringify(body).slice(0, 120))
  assert.equal(errorCode(await push(a, { transactions: Array.from({ length: 100 }, () => transaction()), budgets: [budget()] })), 'TOO_MANY_CHANGES')
  assert.equal(errorCode(await api.call('GET', '/finance/changes')), 'UNAUTHENTICATED')
})
