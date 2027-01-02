const HOUR = 3_600_000
const DAY = 24 * HOUR
/** Addis Ababa is always 3 hours ahead of UTC. */
const ZONE = 3 * HOUR

export const PERIODS = ['1', '7', '30', '91', '182', '364', 'all'] as const
export type Period = (typeof PERIODS)[number]
export type Window = { today: number; start: number; /** The first point on the chart and the time between points. */ first: number; step: number; points: number; /** The same stretch of time just before. */ before: [number, number] | null }

/**
 * The days a period covers, ending today in Addis Ababa, and how its chart is cut: by hour for one day, by day up to
 * a month, by week up to half a year, else by 4 weeks. All times are in milliseconds.
 */
export function windowOf(period: Period, now: number, oldest: number): Window {
  const today = Math.floor((now + ZONE) / DAY) * DAY - ZONE
  const days = period === 'all' ? Math.max(1, Math.ceil((today + DAY - oldest) / DAY)) : Number(period)
  const start = today - (days - 1) * DAY
  const before: Window['before'] = start - days * DAY >= oldest && period !== 'all' ? [start - days * DAY, now - days * DAY] : null
  if (days === 1) return { today, start, first: today, step: HOUR, points: Math.floor((now - today) / HOUR) + 1, before }
  const step = days <= 31 ? DAY : days <= 182 ? 7 * DAY : 28 * DAY
  const points = Math.ceil((days * DAY) / step)
  return { today, start, first: today + DAY - points * step, step, points, before }
}
