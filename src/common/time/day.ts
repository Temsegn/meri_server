import { z } from 'zod'

/** A calendar day, "YYYY-MM-DD" (Gregorian), stored as a Postgres `date`. */
export const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-22.')
  .refine((day) => {
    const date = toDay(day)
    return !Number.isNaN(date.getTime()) && dayOf(date) === day
  }, 'This date doesn’t exist.')

/** A time of day on the phone's clock, "HH:mm" (24 hours). */
export const clockTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 07:30.')

export const toDay = (day: string) => new Date(`${day}T00:00:00.000Z`)
export const dayOf = (date: Date) => date.toISOString().slice(0, 10)
