import { z } from 'zod'
import { idSchema } from '../../../common/validation/id'
import { changedAtSchema, changeList, deletionFields, distinct } from '../../../core/sync/sync'
import { NOTE_LIMITS } from '../constants/notes.constants'

const text = (min: number, max: number) => z.string().trim().min(min).max(max)

const checklistItem = z.object({ id: text(1, 40), text: z.string().max(500), done: z.boolean() }).strict()

/** The phone sends the whole note on every change; a field left out is cleared. */
const noteChange = z.discriminatedUnion('deleted', [
  z.object({ id: idSchema, ...deletionFields }).strict(),
  z
    .object({
      id: idSchema,
      deleted: z.literal(false),
      updatedAt: changedAtSchema,
      createdAt: changedAtSchema,
      title: z.string().trim().max(200),
      content: z.string().max(NOTE_LIMITS.content),
      category: text(1, 40),
      folder: text(1, 60).optional(),
      tags: z
        .array(text(1, 30))
        .max(NOTE_LIMITS.tags)
        .default([])
        .refine((tags) => distinct(tags, (tag) => tag.toLowerCase()), 'List each tag once.'),
      pinned: z.boolean(),
      favorite: z.boolean().default(false),
      checklist: z
        .array(checklistItem)
        .max(NOTE_LIMITS.checklist)
        .default([])
        .refine((items) => distinct(items, (item) => item.id), 'List each checklist item once.'),
    })
    .strict(),
])

export const pushChangesSchema = z.object({ notes: changeList(noteChange, (change) => change.id, 'note') }).strict()

export type PushChangesDto = z.infer<typeof pushChangesSchema>
export type NoteChange = PushChangesDto['notes'][number]
