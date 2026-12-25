import { dayOf, monthOf } from '../../../common/time/day'

/** How records leave the server: amounts as plain numbers of santim; a deleted record is only its id. */
type Synced = { id: string; updatedAt: Date; deletedAt: Date | null; revision: bigint; amount: bigint }

const gone = ({ id, updatedAt }: Synced) => ({ id, deleted: true as const, updatedAt })

type TransactionRow = Synced & { type: string; category: string; date: Date; description: string; note: string | null; method: string }
export function transactionView(row: TransactionRow) {
  if (row.deletedAt) return gone(row)
  const { deletedAt: _, revision: __, amount, date, ...fields } = row
  return { ...fields, amount: Number(amount), date: dayOf(date), deleted: false }
}

type LoanRow = Synced & { direction: string; person: string; contact: string | null; date: Date; dueDate: Date | null; method: string; note: string | null }
export function loanView(row: LoanRow) {
  if (row.deletedAt) return gone(row)
  const { deletedAt: _, revision: __, amount, date, dueDate, ...fields } = row
  return { ...fields, amount: Number(amount), date: dayOf(date), dueDate: dueDate && dayOf(dueDate), deleted: false }
}

type PaymentRow = Synced & { loanId: string; date: Date; method: string; note: string | null }
export function paymentView(row: PaymentRow) {
  if (row.deletedAt) return gone(row)
  const { deletedAt: _, revision: __, amount, date, ...fields } = row
  return { ...fields, amount: Number(amount), date: dayOf(date), deleted: false }
}

type BudgetRow = Synced & { category: string; month: Date; type: string }
export function budgetView(row: BudgetRow) {
  if (row.deletedAt) return gone(row)
  const { deletedAt: _, revision: __, amount, month, ...fields } = row
  return { ...fields, amount: Number(amount), month: monthOf(month), deleted: false }
}

type CategoriesRow = { income: string[]; expense: string[]; updatedAt: Date; revision: bigint }
export const categoriesView = ({ income, expense, updatedAt }: CategoriesRow) => ({ income, expense, updatedAt })
