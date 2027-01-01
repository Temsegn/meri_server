import { z } from 'zod'
import { clockTimeSchema, daySchema } from '../../../common/time/day'
import { NOTE_ACTIONS } from '../constants/prompts'

const language = z.enum(['en', 'am']).catch('en')
const data = z.unknown().optional()

/** The parts of the app the assistant may see. Anything else sent is dropped here, so passwords can never reach Google. */
const contextSchema = z.object({
  firstName: data,
  habitsToday: data,
  tasksToday: data,
  dayStreak: data,
  weekRate: data,
  slipping: data,
  memories: data,
  habits: data,
  overdueTasks: data,
  upcomingTasks: data,
  pastTasks: data,
  alarms: data,
  finance: data,
  mealsToday: data,
  mealsTomorrow: data,
  waterToday: data,
  reviewToday: data,
  settings: data,
  foods: data,
  contactsCount: data,
  contacts: data,
  clothes: data,
  notes: data,
})

export const chatSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().trim().min(1).max(4_000) }))
    .min(1)
    .max(20)
    .refine((messages) => messages.at(-1)?.role === 'user', 'The last message must be the user’s.'),
  context: contextSchema.default({}),
  today: daySchema,
  now: clockTimeSchema,
  language,
  /** The user spoke, and the reply is read out loud. */
  voice: z.boolean().default(false),
})
export type ChatDto = z.infer<typeof chatSchema>

export const noteSchema = z
  .object({
    action: z.enum(NOTE_ACTIONS),
    title: z.string().max(500).default(''),
    content: z.string().trim().min(1, 'Write something in the note first.').max(40_000),
    question: z.string().trim().min(1).max(1_000).optional(),
    language,
  })
  .refine((body) => body.action !== 'ask' || body.question, { message: 'Write a question.', path: ['question'] })
export type NoteDto = z.infer<typeof noteSchema>

/** The user's own habit and task names, one on each line, to help with spelling. */
export const phrasesSchema = z
  .string()
  .max(20_000)
  .default('')
  .transform((lines) => lines.split('\n').map((line) => line.trim().slice(0, 80)).filter(Boolean).slice(0, 60))
  .catch([])
