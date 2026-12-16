import { z } from 'zod'
import type { CollectionHandler } from '../../synchronization/handlers/collection-registry'
import { day, id, image, item, name, text, timestamp } from '../../synchronization/handlers/primitives'

export const contactSchema = item({
  id,
  firstName: name(80),
  lastName: text(80).optional(),
  photo: image.optional(),
  phone: text(40).optional(),
  email: text(200).optional(),
  company: text(120).optional(),
  jobTitle: text(120).optional(),
  birthday: day.optional(),
  address: text(300).optional(),
  category: text(40).optional(),
  website: text(300).optional(),
  socials: z.record(text(40), text(200)).optional(),
  notes: text(5000).optional(),
  favorite: z.boolean().optional(),
  createdAt: timestamp.optional(),
  updatedAt: timestamp.optional(),
})
export type Contact = z.infer<typeof contactSchema>

export const contactsCollections: CollectionHandler[] = [
  // Contact photos are embedded as resized data URLs.
  { owner: 'contacts', collection: 'contacts', keyedBy: 'id', maxBytes: 3 * 1024 * 1024, schema: contactSchema },
]
