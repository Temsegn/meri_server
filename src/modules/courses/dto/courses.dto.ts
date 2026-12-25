import { z } from 'zod'
import { idSchema } from '../../../common/validation/id'
import { distinct } from '../../../core/sync/sync'
import { COURSE_LIMITS } from '../constants/courses.constants'

const text = (max: number) => z.string().trim().min(1).max(max)

/** A step keeps its id (and everyone's progress on it) when sent back with it; a step without an id is new. */
const step = z.object({ id: idSchema.optional(), title: text(COURSE_LIMITS.title), body: text(COURSE_LIMITS.stepBody) }).strict()

/** The whole course, steps in order: steps left out are removed. */
export const saveCourseSchema = z
  .object({
    title: text(COURSE_LIMITS.title),
    summary: text(COURSE_LIMITS.summary),
    published: z.boolean().default(false),
    steps: z
      .array(step)
      .min(1)
      .max(COURSE_LIMITS.steps)
      .refine((steps) => distinct(steps.filter((s) => s.id), (s) => s.id ?? ''), 'List each step once.'),
  })
  .strict()

export type SaveCourseDto = z.infer<typeof saveCourseSchema>
export type StepInput = SaveCourseDto['steps'][number]
