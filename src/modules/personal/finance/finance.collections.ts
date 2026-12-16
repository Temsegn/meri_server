import { z } from 'zod'
import type { CollectionHandler } from '../../synchronization/handlers/collection-registry'
import { day, id, item, money, name, text } from '../../synchronization/handlers/primitives'

const KB = 1024
const owner = 'personal-finance'
const method = z.enum(['cash', 'bank', 'mobile', 'other'])

export const transactionSchema = item({
  id,
  type: z.enum(['income', 'expense']),
  amount: money,
  category: text(80),
  date: day,
  description: text(500).optional(),
  note: text(2000).optional(),
  method: method.optional(),
})

export const loanSchema = item({
  id,
  direction: z.enum(['lent', 'borrowed']),
  person: name(120),
  contact: text(200).optional(),
  amount: money,
  date: day,
  dueDate: day.optional(),
  method: method.optional(),
  note: text(2000).optional(),
  payments: z.array(item({ id, amount: money, date: day, method: method.optional(), note: text(500).optional() })).max(1000).optional(),
})

export const budgetSchema = item({
  id,
  category: text(80),
  amount: money,
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2000).max(2200),
  type: z.enum(['progressive', 'oneTime']),
})

const categoryList = z.array(name(80)).max(200)
export const categoriesSchema = item({ income: categoryList, expense: categoryList })

export type Transaction = z.infer<typeof transactionSchema>
export type Loan = z.infer<typeof loanSchema>
export type Budget = z.infer<typeof budgetSchema>

export const financeCollections: CollectionHandler[] = [
  { owner, collection: 'transactions', keyedBy: 'id', maxBytes: 8 * KB, schema: transactionSchema },
  { owner, collection: 'loans', keyedBy: 'id', maxBytes: 128 * KB, schema: loanSchema },
  { owner, collection: 'budgets', keyedBy: 'id', maxBytes: 4 * KB, schema: budgetSchema },
  { owner, collection: 'meta', field: 'categories', keyedBy: 'field', maxBytes: 32 * KB, schema: categoriesSchema },
]
