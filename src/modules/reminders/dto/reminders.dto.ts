import { z } from 'zod'
import { clockTimeSchema } from '../../../common/time/day'
import { idSchema } from '../../../common/validation/id'
import { changedAtSchema, changeList, deletionFields, distinct } from '../../../core/sync/sync'

/** The phone sends the whole alarm on every change. */
const alarmChange = z.discriminatedUnion('deleted', [
  z.object({ id: idSchema, ...deletionFields }).strict(),
  z
    .object({
      id: idSchema,
      deleted: z.literal(false),
      updatedAt: changedAtSchema,
      time: clockTimeSchema,
      label: z.string().trim().max(60).default(''),
      days: z
        .array(z.number().int().min(0).max(6))
        .max(7)
        .refine((days) => distinct(days, String), 'List each weekday once.'),
      enabled: z.boolean(),
      snoozeMinutes: z.number().int().min(20).max(30),
    })
    .strict(),
])

export const pushChangesSchema = z.object({ alarms: changeList(alarmChange, (change) => change.id, 'alarm') }).strict()

export type PushChangesDto = z.infer<typeof pushChangesSchema>
