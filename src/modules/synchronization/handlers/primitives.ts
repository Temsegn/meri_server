import { z } from 'zod'

/** Building blocks for synced-record schemas. They mirror the app's models (mobile_app/lib/data/models). */

const DAY = /^\d{4}-\d{2}-\d{2}$/
export const isDay = (value: string) => DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))

export const id = z.string().min(1).max(64)
export const day = z.string().refine(isDay, 'Must be a date (YYYY-MM-DD).')
export const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Must be a time (HH:mm).')
export const timestamp = z.string().max(40).refine((v) => !Number.isNaN(Date.parse(v)), 'Must be a date-time.')
export const text = (max: number) => z.string().max(max)
export const name = (max = 200) => z.string().trim().min(1, 'Required.').max(max)
/** Money as the app stores it: a plain number, never negative. */
export const money = z.number().finite().min(0).max(1_000_000_000_000)
export const count = (max: number) => z.number().int().min(0).max(max)
export const weekdays = z.array(z.number().int().min(0).max(6)).max(7)
/** An embedded image (resized data URL) or a link. */
export const image = z.string().max(3_000_000)

/**
 * An item object: known fields are checked, unknown ones are kept, so a newer app version
 * that adds a field still syncs through an older server.
 */
export const item = <T extends z.ZodRawShape>(shape: T) => z.object(shape).passthrough()
