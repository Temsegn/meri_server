import { z } from 'zod'
import { PLAN_LIMITS } from '../constants/plans'

export const planIdSchema = z.string().regex(/^[\w-]{1,40}$/)

/** The whole plan, for adding one and for changing one. */
export const savePlanSchema = z
  .object({
    name: z.string().trim().min(1, 'Write the plan name.').max(PLAN_LIMITS.name),
    months: z.number().int().min(1, 'Write a length from 1 to 36 months.').max(PLAN_LIMITS.months, 'Write a length from 1 to 36 months.'),
    priceSantim: z.number().int().min(PLAN_LIMITS.minSantim, 'Write a price from 1 to 100,000 ETB.').max(PLAN_LIMITS.maxSantim, 'Write a price from 1 to 100,000 ETB.'),
  })
  .strict()

export type SavePlanDto = z.infer<typeof savePlanSchema>
