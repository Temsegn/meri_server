import { z } from 'zod'
import { idSchema } from '../../../common/validation/id'
import { clockTimeSchema, daySchema } from '../../../common/time/day'
import { changedAtSchema, distinct, SYNC_LIMITS } from '../../../core/sync/sync'

const text = (min: number, max: number) => z.string().trim().min(min).max(max)
const deletion = { deleted: z.literal(true), updatedAt: changedAtSchema }

/** The phone sends the whole record on every change; a field left out is cleared. */
const habitChange = z.discriminatedUnion('deleted', [
  z.object({ id: idSchema, ...deletion }).strict(),
  z
    .object({
      id: idSchema,
      deleted: z.literal(false),
      updatedAt: changedAtSchema,
      name: text(2, 80),
      description: text(1, 500).optional(),
      kind: z.enum(['good', 'reduce']),
      category: text(1, 40),
      icon: text(1, 40),
      days: z
        .array(z.number().int().min(0).max(6))
        .min(1)
        .max(7)
        .refine((days) => distinct(days, String), 'List each weekday once.'),
      targetType: z.enum(['check', 'quantity', 'duration']),
      target: z.number().int().min(1).max(10_000),
      unit: text(1, 20).optional(),
      reminder: clockTimeSchema.optional(),
      startDate: daySchema,
    })
    .strict(),
])

const logChange = z.discriminatedUnion('deleted', [
  z.object({ habitId: idSchema, date: daySchema, ...deletion }).strict(),
  z
    .object({ habitId: idSchema, date: daySchema, deleted: z.literal(false), updatedAt: changedAtSchema, value: z.number().int().min(0).max(100_000) })
    .strict(),
])

const challengeChange = z.discriminatedUnion('deleted', [
  z.object({ id: idSchema, ...deletion }).strict(),
  z
    .object({
      id: idSchema,
      deleted: z.literal(false),
      updatedAt: changedAtSchema,
      title: text(2, 80),
      duration: z.number().int().min(1).max(366),
      startDate: daySchema,
      habitId: idSchema.optional(),
      completedDates: z
        .array(daySchema)
        .max(366)
        .refine((days) => distinct(days, String), 'List each date once.'),
    })
    .strict(),
])

const changes = <T extends z.ZodTypeAny>(item: T, key: (change: z.infer<T>) => string, what: string) =>
  z
    .array(item)
    .max(SYNC_LIMITS.changes)
    .default([])
    .refine((list) => distinct(list, key), `Send each ${what} once.`)

export const pushChangesSchema = z
  .object({
    habits: changes(habitChange, (change) => change.id, 'habit'),
    logs: changes(logChange, (change) => `${change.habitId}|${change.date}`, 'habit and day'),
    challenges: changes(challengeChange, (change) => change.id, 'challenge'),
  })
  .strict()

export type PushChangesDto = z.infer<typeof pushChangesSchema>
export type HabitChange = PushChangesDto['habits'][number]
export type LogChange = PushChangesDto['logs'][number]
export type ChallengeChange = PushChangesDto['challenges'][number]
