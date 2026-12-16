import type { CollectionHandler } from '../../synchronization/handlers/collection-registry'
import { day, item, text } from '../../synchronization/handlers/primitives'

/** The end-of-day review in Daily Plan, one per date. */
export const reviewSchema = item({ date: day, completed: text(5000), missed: text(5000), wentWell: text(5000), improve: text(5000) })

export const plansCollections: CollectionHandler[] = [{ owner: 'plans', collection: 'reviews', keyedBy: 'date', maxBytes: 32 * 1024, schema: reviewSchema }]
