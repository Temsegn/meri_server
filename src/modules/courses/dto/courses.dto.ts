import { z } from 'zod'
import { idSchema } from '../../../common/validation/id'
import { distinct } from '../../../core/sync/sync'
import { COURSE_LIMITS } from '../constants/courses.constants'

const text = (max: number) => z.string().trim().min(1).max(max)

/** A step keeps its id (and everyone's progress on it) when sent back with it; a step without an id is new. */
const step = z
  .object({ id: idSchema.optional(), title: z.string().trim().min(1, 'Every step needs a title.').max(COURSE_LIMITS.title), body: z.string().trim().max(COURSE_LIMITS.stepBody) })
  .strict()

/** The whole course, steps in order: steps left out are removed. Files have their own calls. */
export const saveCourseSchema = z
  .object({
    title: text(COURSE_LIMITS.title),
    summary: z.string().trim().max(COURSE_LIMITS.summary),
    category: text(COURSE_LIMITS.category),
    published: z.boolean().default(false),
    steps: z
      .array(step)
      .max(COURSE_LIMITS.steps)
      .refine((steps) => distinct(steps.filter((s) => s.id), (s) => s.id ?? ''), 'List each step once.'),
  })
  .strict()
  .refine((course) => !course.published || course.steps.length > 0, { message: 'Add at least one step before you publish.', path: ['steps'] })

export const addCourseFileSchema = z
  .object({
    name: text(COURSE_LIMITS.fileName),
    type: z.string().trim().toLowerCase().regex(/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/, 'Use a content type like application/pdf.').max(100),
    size: z.number().int().min(1, 'This file is empty.').max(COURSE_LIMITS.fileBytes, 'Use files up to 500 MB.'),
  })
  .strict()

export type SaveCourseDto = z.infer<typeof saveCourseSchema>
export type StepInput = SaveCourseDto['steps'][number]
export type AddCourseFileDto = z.infer<typeof addCourseFileSchema>
