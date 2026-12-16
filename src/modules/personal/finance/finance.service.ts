import { Injectable } from '@nestjs/common'
import { inRange, type DateRange } from '../../../common/dto/date-range.dto'
import { SyncService } from '../../synchronization/sync/sync.service'
import type { Budget, Loan, Transaction } from './finance.collections'

/** Cents-exact sum: amounts are stored as decimal numbers, so add them as integer cents. */
const sum = (values: number[]) => values.reduce((total, v) => total + Math.round(v * 100), 0) / 100

/** Reads and totals the user's own money records (from the app). Meri's billing lives in modules/finance. */
@Injectable()
export class PersonalFinanceService {
  constructor(private readonly sync: SyncService) {}

  async transactions(userId: string, range: DateRange) {
    const items = (await this.sync.live<Transaction>(userId, 'transactions')).map((r) => r.data).filter((t) => inRange(t.date, range))
    return items.sort((a, b) => b.date.localeCompare(a.date))
  }

  /** Income, spending and per-category totals for one month ("YYYY-MM"), with each budget's progress. */
  async summary(userId: string, month: string) {
    const [year, mm] = month.split('-').map(Number)
    const from = `${month}-01`
    const to = `${month}-${String(new Date(Date.UTC(year, mm, 0)).getUTCDate()).padStart(2, '0')}`
    const [items, budgets] = await Promise.all([this.transactions(userId, { from, to }), this.sync.live<Budget>(userId, 'budgets')])

    const income = sum(items.filter((t) => t.type === 'income').map((t) => t.amount))
    const expense = sum(items.filter((t) => t.type === 'expense').map((t) => t.amount))
    const byCategory = new Map<string, { type: string; category: string; values: number[] }>()
    for (const t of items) {
      const key = `${t.type}:${t.category}`
      const row = byCategory.get(key) ?? { type: t.type, category: t.category, values: [] }
      row.values.push(t.amount)
      byCategory.set(key, row)
    }
    const categories = [...byCategory.values()].map((c) => ({ type: c.type, category: c.category, total: sum(c.values), count: c.values.length }))
    categories.sort((a, b) => b.total - a.total)
    const spentIn = (category: string) => categories.find((c) => c.type === 'expense' && c.category === category)?.total ?? 0

    return {
      month,
      income,
      expense,
      net: sum([income, -expense]),
      categories,
      budgets: budgets
        .map((b) => b.data)
        .filter((b) => b.type === 'progressive' || (b.year === year && b.month === mm))
        .map((b) => ({ ...b, spent: spentIn(b.category), remaining: sum([b.amount, -spentIn(b.category)]) })),
    }
  }

  /** Loans with what is still owed, open ones first by due date. */
  async loans(userId: string) {
    const loans = (await this.sync.live<Loan>(userId, 'loans')).map((r) => r.data)
    const withBalance = loans.map((l) => {
      const paid = sum((l.payments ?? []).map((p) => p.amount))
      return { ...l, paid, remaining: Math.max(0, sum([l.amount, -paid])) }
    })
    return withBalance.sort((a, b) => Number(a.remaining === 0) - Number(b.remaining === 0) || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
  }
}
