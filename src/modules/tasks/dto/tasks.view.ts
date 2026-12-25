import { dayOf } from '../../../common/time/day'

/** How records leave the server: a deleted one is only its key, so nothing of it lingers on other phones. */
type Synced = { updatedAt: Date; deletedAt: Date | null; revision: bigint }

type TaskRow = Synced & {
  id: string
  title: string
  date: Date
  time: string | null
  priority: string
  category: string | null
  description: string | null
  reminder: boolean
  important: boolean
  done: boolean
}
type ReviewRow = Synced & { date: Date; completed: string; missed: string; wentWell: string; improve: string }

export function taskView({ deletedAt, updatedAt, date, revision: _, ...task }: TaskRow) {
  if (deletedAt) return { id: task.id, deleted: true, updatedAt }
  return { ...task, date: dayOf(date), updatedAt, deleted: false }
}

export function reviewView({ deletedAt, updatedAt, date, revision: _, ...review }: ReviewRow) {
  if (deletedAt) return { date: dayOf(date), deleted: true, updatedAt }
  return { ...review, date: dayOf(date), updatedAt, deleted: false }
}
