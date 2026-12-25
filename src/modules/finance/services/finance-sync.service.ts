import { Injectable } from '@nestjs/common'
import { toDay, toMonth } from '../../../common/time/day'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { assertPushSize, decide, entries, pullPage, type Stored, SYNC_LIMITS } from '../../../core/sync/sync'
import { SyncService } from '../../../core/sync/sync.service'
import { FINANCE_SCOPE } from '../constants/finance.constants'
import type { BudgetChange, CategoriesChange, LoanChange, PaymentChange, PushChangesDto, TransactionChange } from '../dto/finance.dto'
import { budgetView, categoriesView, loanView, paymentView, transactionView } from '../dto/finance.view'
import { type BudgetData, BudgetRepository } from '../repositories/budget.repository'
import { FinanceCategoriesRepository } from '../repositories/finance-categories.repository'
import { type LoanData, LoanRepository } from '../repositories/loan.repository'
import { type LoanPaymentData, LoanPaymentRepository } from '../repositories/loan-payment.repository'
import { type TransactionData, TransactionRepository } from '../repositories/transaction.repository'

type Keyed = { id: string; deleted: boolean; updatedAt: Date }
type Table<D> = {
  stored: (tx: Db, ids: string[]) => Promise<(Stored & { id: string })[]>
  create: (tx: Db, userId: string, rows: D[]) => Promise<void>
  replace: (tx: Db, row: D) => Promise<void>
  markDeleted: (tx: Db, id: string, updatedAt: Date) => Promise<void>
}

/**
 * Keeps a user's money records the same on all their phones, by core/sync's rules: transactions, loans with their
 * payments, monthly budgets, and the user's own category names.
 */
@Injectable()
export class FinanceSyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: SyncService,
    private readonly transactions: TransactionRepository,
    private readonly loans: LoanRepository,
    private readonly payments: LoanPaymentRepository,
    private readonly budgets: BudgetRepository,
    private readonly categories: FinanceCategoriesRepository,
  ) {}

  async pull(userId: string, since: number) {
    await this.sync.assertFresh(FINANCE_SCOPE, since)
    const take = SYNC_LIMITS.page + 1
    const [transactions, loans, payments, budgets, categories] = await Promise.all([
      this.transactions.changedSince(userId, since, take),
      this.loans.changedSince(userId, since, take),
      this.payments.changedSince(userId, since, take),
      this.budgets.changedSince(userId, since, take),
      this.categories.changedSince(userId, since),
    ])
    const { categories: changedCategories, ...page } = pullPage(since, {
      transactions: entries(transactions, transactionView),
      loans: entries(loans, loanView),
      payments: entries(payments, paymentView),
      budgets: entries(budgets, budgetView),
      categories: entries(categories, categoriesView),
    })
    return { ...page, categories: changedCategories[0] ?? null }
  }

  /** All or nothing: loans before payments, so a payment can belong to a loan created in the same push. */
  async push(userId: string, changes: PushChangesDto) {
    assertPushSize(changes.transactions, changes.loans, changes.payments, changes.budgets, changes.categories ? [changes.categories] : [])
    await this.prisma.$transaction(async (tx) => {
      await this.sync.lockUser(tx, FINANCE_SCOPE, userId)
      await this.apply(tx, userId, changes.transactions, this.transactions, transactionData)
      await this.applyLoans(tx, userId, changes.loans)
      await this.applyPayments(tx, userId, changes.payments)
      await this.apply(tx, userId, changes.budgets, this.budgets, budgetData)
      if (changes.categories) await this.applyCategories(tx, userId, changes.categories)
    })
  }

  /**
   * The shared path for records keyed by their own id. TypeScript can't narrow a generic union on `deleted`, so the
   * kept branch is cast once here; the schemas guarantee a change without `deleted: true` is a whole record.
   */
  private async apply<C extends Keyed, D>(tx: Db, userId: string, changes: C[], table: Table<D>, toData: (change: Exclude<C, { deleted: true }>) => D) {
    if (!changes.length) return
    const stored = new Map((await table.stored(tx, changes.map((change) => change.id))).map((row) => [row.id, row]))
    const created: D[] = []
    for (const change of changes) {
      const action = decide(change, stored.get(change.id), userId)
      if (action === 'skip') continue
      if (change.deleted) await table.markDeleted(tx, change.id, change.updatedAt)
      else if (action === 'create') created.push(toData(change as Exclude<C, { deleted: true }>))
      else await table.replace(tx, toData(change as Exclude<C, { deleted: true }>))
    }
    if (created.length) await table.create(tx, userId, created)
  }

  /** A deleted loan takes its payments with it. */
  private async applyLoans(tx: Db, userId: string, changes: LoanChange[]) {
    await this.apply(tx, userId, changes, this.loans, loanData)
    for (const change of changes) {
      if (change.deleted) await this.payments.markDeletedFor(tx, change.id, change.updatedAt)
    }
  }

  /** Payments only for the user's own loans that still exist; anything else is ignored. */
  private async applyPayments(tx: Db, userId: string, changes: PaymentChange[]) {
    const loanIds = [...new Set(changes.flatMap((change) => (change.deleted ? [] : [change.loanId])))]
    const live = loanIds.length ? await this.loans.liveIds(tx, userId, loanIds) : new Set<string>()
    const wanted = changes.filter((change) => change.deleted || live.has(change.loanId))
    await this.apply(tx, userId, wanted, this.payments, paymentData)
  }

  private async applyCategories(tx: Db, userId: string, change: CategoriesChange) {
    const stored = await this.categories.stored(tx, userId)
    if (decide({ ...change, deleted: false }, stored ? { ...stored, deletedAt: null } : undefined, userId) === 'skip') return
    await this.categories.save(tx, userId, change)
  }
}

const transactionData = ({ deleted: _, amount, date, note, ...fields }: Exclude<TransactionChange, { deleted: true }>): TransactionData => ({
  ...fields,
  amount: BigInt(amount),
  date: toDay(date),
  note: note ?? null,
})

const loanData = ({ deleted: _, amount, date, dueDate, contact, note, ...fields }: Exclude<LoanChange, { deleted: true }>): LoanData => ({
  ...fields,
  amount: BigInt(amount),
  date: toDay(date),
  dueDate: dueDate ? toDay(dueDate) : null,
  contact: contact ?? null,
  note: note ?? null,
})

const paymentData = ({ deleted: _, amount, date, note, ...fields }: Exclude<PaymentChange, { deleted: true }>): LoanPaymentData => ({
  ...fields,
  amount: BigInt(amount),
  date: toDay(date),
  note: note ?? null,
})

const budgetData = ({ deleted: _, amount, month, ...fields }: Exclude<BudgetChange, { deleted: true }>): BudgetData => ({
  ...fields,
  amount: BigInt(amount),
  month: toMonth(month),
})
