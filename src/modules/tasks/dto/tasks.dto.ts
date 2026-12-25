import { z } from 'zod'
import { clockTimeSchema, daySchema } from '../../../common/time/day'
import { idSchema } from '../../../common/validation/id'
import { changedAtSchema, changeList, deletionFields } from '../../../core/sync/sync'

const text = (min: number, max: number) => z.string().trim().min(min).max(max)

/** The phone sends the whole record on every change; a field left out is cleared. */
const taskChange = z.discriminatedUnion('deleted', [
  z.object({ id: idSchema, ...deletionFields }).strict(),
  z
    .object({
      id: idSchema,
      deleted: z.literal(false),
      updatedAt: changedAtSchema,
      title: text(1, 120),
      date: daySchema,
      time: clockTimeSchema.optional(),
      priority: z.enum(['high', 'medium', 'low']),
      category: text(1, 40).optional(),
      description: text(1, 1000).optional(),
      reminder: z.boolean(),
      important: z.boolean(),
      done: z.boolean(),
    })
    .strict(),
])

const answer = z.string().trim().max(2000)

const reviewChange = z.discriminatedUnion('deleted', [
  z.object({ date: daySchema, ...deletionFields }).strict(),
  z
    .object({ date: daySchema, deleted: z.literal(false), updatedAt: changedAtSchema, completed: answer, missed: answer, wentWell: answer, improve: answer })
    .strict(),
])

export const pushChangesSchema = z
  .object({
    tasks: changeList(taskChange, (change) => change.id, 'task'),
    reviews: changeList(reviewChange, (change) => change.date, 'review day'),
  })
  .strict()

export type PushChangesDto = z.infer<typeof pushChangesSchema>
export type TaskChange = PushChangesDto['tasks'][number]
export type ReviewChange = PushChangesDto['reviews'][number]
