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

/** A Gregorian month, "YYYY-MM", stored as the Postgres `date` of its first day. */
export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a month like 2026-12.')
export const toMonth = (month: string) => toDay(`${month}-01`)
export const monthOf = (date: Date) => dayOf(date).slice(0, 7)

export const toDay = (day: string) => new Date(`${day}T00:00:00.000Z`)
export const dayOf = (date: Date) => date.toISOString().slice(0, 10)

/**
 * The same moment `months` calendar months later (UTC). A day the target month doesn't have becomes its last day,
 * so 31 August + 6 months is 28 (or 29) February, never 3 March.
 */
export function addMonths(from: Date, months: number) {
  const target = new Date(from)
  target.setUTCDate(1)
  target.setUTCMonth(target.getUTCMonth() + months)
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(from.getUTCDate(), lastDay))
  return target
}
