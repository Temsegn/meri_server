import { z } from 'zod'
import { nameSchema } from '../../../common/validation/name'
import { phoneSchema } from '../../../common/validation/phone'

export const updateMeSchema = z
  .object({
    name: nameSchema.optional(),
    language: z.enum(['en', 'am']).optional(),
    calendar: z.enum(['gregorian', 'ethiopian']).optional(),
    /** Optional, never used to sign in; null removes it. */
    phone: phoneSchema.nullable().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), { message: 'Send at least one thing to change.', path: ['body'] })

export const deleteMeSchema = z.object({ confirmToken: z.string().min(20).max(2_000) })

export type UpdateMeDto = z.infer<typeof updateMeSchema>
export type DeleteMeDto = z.infer<typeof deleteMeSchema>
