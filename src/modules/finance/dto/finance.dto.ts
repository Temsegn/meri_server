import { z } from 'zod'
import { santimSchema } from '../../../common/money/etb'
import { daySchema, monthSchema } from '../../../common/time/day'
import { idSchema } from '../../../common/validation/id'
import { changedAtSchema, changeList, deletionFields, distinct } from '../../../core/sync/sync'
import { MAX_CATEGORIES } from '../constants/finance.constants'

const text = (min: number, max: number) => z.string().trim().min(min).max(max)
const method = z.enum(['cash', 'bank', 'mobile', 'other'])
const note = text(1, 500).optional()
const record = <T extends z.ZodRawShape>(fields: T) =>
  z.discriminatedUnion('deleted', [
    z.object({ id: idSchema, ...deletionFields }).strict(),
    z.object({ id: idSchema, deleted: z.literal(false), updatedAt: changedAtSchema, ...fields }).strict(),
  ])

/** Each record is sent whole on every change; a field left out is cleared. Amounts are santim. */
const transactionChange = record({
  type: z.enum(['income', 'expense']),
  amount: santimSchema,
  category: text(1, 40),
  date: daySchema,
  description: z.string().trim().max(200).default(''),
  note,
  method,
})

const loanChange = record({
  direction: z.enum(['lent', 'borrowed']),
  person: text(1, 80),
  contact: text(1, 80).optional(),
  amount: santimSchema,
  date: daySchema,
  dueDate: daySchema.optional(),
  method,
  note,
})

const paymentChange = record({ loanId: idSchema, amount: santimSchema, date: daySchema, method, note })

const budgetChange = record({ category: text(1, 40), amount: santimSchema, month: monthSchema, type: z.enum(['progressive', 'oneTime']) })

const names = z
  .array(text(1, 40))
  .max(MAX_CATEGORIES)
  .refine((list) => distinct(list, (name) => name.toLowerCase()), 'List each category once.')

/** The user's own category names, replaced as a whole. */
const categoriesChange = z.object({ updatedAt: changedAtSchema, income: names, expense: names }).strict()

export const pushChangesSchema = z
  .object({
    transactions: changeList(transactionChange, (change) => change.id, 'transaction'),
    loans: changeList(loanChange, (change) => change.id, 'loan'),
    payments: changeList(paymentChange, (change) => change.id, 'loan payment'),
    budgets: changeList(budgetChange, (change) => change.id, 'budget'),
    categories: categoriesChange.optional(),
  })
  .strict()

export type PushChangesDto = z.infer<typeof pushChangesSchema>
export type TransactionChange = PushChangesDto['transactions'][number]
export type LoanChange = PushChangesDto['loans'][number]
export type PaymentChange = PushChangesDto['payments'][number]
export type BudgetChange = PushChangesDto['budgets'][number]
export type CategoriesChange = NonNullable<PushChangesDto['categories']>
