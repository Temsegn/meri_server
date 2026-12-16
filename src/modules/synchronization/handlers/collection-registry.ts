import { Injectable, Logger } from '@nestjs/common'
import type { z } from 'zod'
import { isDay } from './primitives'

/**
 * How one synced collection is checked. Feature modules (habits, plan, notes, finance, food, passwords,
 * memory) register these; the sync engine refuses any record that no module owns or that breaks its rules.
 */
export type CollectionHandler = {
  /** Wire name, as the app sends it ("habits", "mealPlan", "meta"…). */
  collection: string
  /** For "meta" records: the one field this handler owns ("vault", "categories"…). */
  field?: string
  /** What the record key is: the item's `id`, a YYYY-MM-DD date, or a meta field name. */
  keyedBy: 'id' | 'date' | 'field'
  schema: z.ZodTypeAny
  /** Largest allowed JSON size of one record. */
  maxBytes: number
  /** Module that owns it, for logs and errors. */
  owner: string
}

export type CheckedRecord = { collection: string; key: string; data?: unknown; deleted: boolean }

const KB = 1024

@Injectable()
export class CollectionRegistry {
  private readonly logger = new Logger(CollectionRegistry.name)
  private readonly handlers = new Map<string, CollectionHandler>()

  private id(collection: string, field?: string) {
    return field ? `${collection}/${field}` : collection
  }

  register(...handlers: CollectionHandler[]) {
    for (const h of handlers) {
      const id = this.id(h.collection, h.field)
      const existing = this.handlers.get(id)
      if (existing) throw new Error(`Sync collection "${id}" is registered twice (${existing.owner}, ${h.owner}).`)
      this.handlers.set(id, h)
    }
  }

  find(collection: string, key: string): CollectionHandler | undefined {
    return this.handlers.get(this.id(collection, key)) ?? this.handlers.get(collection)
  }

  /** Every registered collection id, for diagnostics and tests. */
  list() {
    return [...this.handlers.values()].map((h) => ({ id: this.id(h.collection, h.field), owner: h.owner }))
  }

  /**
   * Why a record can't be stored, or null when it's fine. Deletions only need a known collection.
   * Values must already be valid JSON (they come from the request body).
   */
  check(record: CheckedRecord): string | null {
    const handler = this.find(record.collection, record.key)
    if (!handler || (handler.collection === 'meta' && handler.field !== record.key)) return `Unknown collection "${record.collection}${record.collection === 'meta' ? `/${record.key}` : ''}".`
    if (handler.keyedBy === 'date' && !isDay(record.key)) return 'Key must be a date (YYYY-MM-DD).'
    if (record.deleted) return null

    const size = Buffer.byteLength(JSON.stringify(record.data ?? null))
    if (size > handler.maxBytes) return `Too large (${Math.ceil(size / KB)} KB; limit ${Math.floor(handler.maxBytes / KB)} KB).`

    const parsed = handler.schema.safeParse(record.data)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      return `${issue.path.length ? `${issue.path.join('.')}: ` : ''}${issue.message}`
    }
    if (handler.keyedBy === 'id') {
      const id = (record.data as { id?: unknown } | null)?.id
      if (id !== record.key) return 'Key must match the item id.'
    }
    return null
  }

  /** Runs after every module's onModuleInit, so the count includes all of them. */
  onApplicationBootstrap() {
    this.logger.log(`${this.handlers.size} sync collections registered`)
  }
}
