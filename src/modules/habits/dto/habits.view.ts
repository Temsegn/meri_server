import { dayOf } from '../../../common/time/day'

/** How records leave the server: a deleted one is only its key, so nothing of it lingers on other phones. */
type Synced = { updatedAt: Date; deletedAt: Date | null; revision: bigint }

type HabitRow = Synced & {
  id: string
  name: string
  description: string | null
  kind: string
  category: string
  icon: string
  days: number[]
  targetType: string
  target: number
  unit: string | null
  reminder: string | null
  startDate: Date
}
type LogRow = Synced & { habitId: string; date: Date; value: number }
type ChallengeRow = Synced & { id: string; title: string; duration: number; startDate: Date; habitId: string | null; completedDates: Date[] }

export function habitView({ deletedAt, updatedAt, startDate, revision: _, ...habit }: HabitRow) {
  if (deletedAt) return { id: habit.id, deleted: true, updatedAt }
  return { ...habit, startDate: dayOf(startDate), updatedAt, deleted: false }
}

export function logView({ habitId, date, value, updatedAt, deletedAt }: LogRow) {
  return deletedAt ? { habitId, date: dayOf(date), deleted: true, updatedAt } : { habitId, date: dayOf(date), value, updatedAt, deleted: false }
}

export function challengeView({ deletedAt, updatedAt, startDate, completedDates, revision: _, ...challenge }: ChallengeRow) {
  if (deletedAt) return { id: challenge.id, deleted: true, updatedAt }
  return { ...challenge, startDate: dayOf(startDate), completedDates: completedDates.map(dayOf), updatedAt, deleted: false }
}
