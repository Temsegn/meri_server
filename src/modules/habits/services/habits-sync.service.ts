import { Injectable } from '@nestjs/common'
import { dayOf, toDay } from '../../../common/time/day'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { decide, SYNC_LIMITS } from '../../../core/sync/sync'
import { SyncService } from '../../../core/sync/sync.service'
import { HABITS_SCOPE } from '../constants/habits.constants'
import { HabitsErrors } from '../constants/habits.errors'
import type { ChallengeChange, HabitChange, LogChange, PushChangesDto } from '../dto/habits.dto'
import { challengeView, habitView, logView } from '../dto/habits.view'
import { type ChallengeData, ChallengeRepository } from '../repositories/challenge.repository'
import { type HabitData, HabitRepository } from '../repositories/habit.repository'
import { HabitLogRepository } from '../repositories/habit-log.repository'

const unique = (values: string[]) => [...new Set(values)]
const logKey = (habitId: string, day: string) => `${habitId}|${day}`

/**
 * Keeps a user's habits, daily check-ins and challenges the same on all their phones. The phone pulls what changed
 * since its cursor and pushes what it changed offline; each record follows core/sync's rules.
 */
@Injectable()
export class HabitsSyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: SyncService,
    private readonly habits: HabitRepository,
    private readonly logs: HabitLogRepository,
    private readonly challenges: ChallengeRepository,
  ) {}

  /**
   * Changes in revision order across the three tables, one page at a time. Taking one more than a page from each
   * table is enough to know the first page of all of them together, and whether more follows.
   */
  async pull(userId: string, since: number) {
    await this.sync.assertFresh(HABITS_SCOPE, since)
    const take = SYNC_LIMITS.page + 1
    const [habits, logs, challenges] = await Promise.all([
      this.habits.changedSince(userId, since, take),
      this.logs.changedSince(userId, since, take),
      this.challenges.changedSince(userId, since, take),
    ])
    const ordered = [
      ...habits.map((row) => ({ revision: row.revision, add: () => page.habits.push(habitView(row)) })),
      ...logs.map((row) => ({ revision: row.revision, add: () => page.logs.push(logView(row)) })),
      ...challenges.map((row) => ({ revision: row.revision, add: () => page.challenges.push(challengeView(row)) })),
    ].sort((a, b) => (a.revision < b.revision ? -1 : 1))
    const taken = ordered.slice(0, SYNC_LIMITS.page)
    const page = {
      habits: [] as ReturnType<typeof habitView>[],
      logs: [] as ReturnType<typeof logView>[],
      challenges: [] as ReturnType<typeof challengeView>[],
    }
    for (const item of taken) item.add()
    return { ...page, since: taken.length ? Number(taken[taken.length - 1].revision) : since, more: ordered.length > taken.length }
  }

  /** All or nothing: habits first, so check-ins and challenges in the same push can point to new habits. */
  async push(userId: string, changes: PushChangesDto) {
    if (changes.habits.length + changes.logs.length + changes.challenges.length > SYNC_LIMITS.changes) throw HabitsErrors.tooManyChanges()
    await this.prisma.$transaction(async (tx) => {
      await this.sync.lockUser(tx, HABITS_SCOPE, userId)
      await this.applyHabits(tx, userId, changes.habits)
      await this.applyLogs(tx, userId, changes.logs)
      await this.applyChallenges(tx, userId, changes.challenges)
    })
  }

  private async applyHabits(tx: Db, userId: string, changes: HabitChange[]) {
    if (!changes.length) return
    const stored = new Map((await this.habits.stored(tx, changes.map((change) => change.id))).map((row) => [row.id, row]))
    const created: HabitData[] = []
    for (const change of changes) {
      const action = decide(change, stored.get(change.id), userId)
      if (action === 'skip') continue
      if (change.deleted) {
        await this.habits.markDeleted(tx, change.id, change.updatedAt)
        await this.logs.markDeletedFor(tx, [change.id], change.updatedAt)
        continue
      }
      const { deleted: _, description, unit, reminder, startDate, ...fields } = change
      const habit = { ...fields, description: description ?? null, unit: unit ?? null, reminder: reminder ?? null, startDate: toDay(startDate) }
      if (action === 'create') created.push(habit)
      else await this.habits.replace(tx, habit)
    }
    if (created.length) await this.habits.create(tx, userId, created)
  }

  /** Check-ins only for the user's habits that still exist; for any other habit there is nothing to keep. */
  private async applyLogs(tx: Db, userId: string, changes: LogChange[]) {
    if (!changes.length) return
    const live = await this.habits.ownIds(tx, userId, unique(changes.map((change) => change.habitId)), true)
    const wanted = changes.filter((change) => live.has(change.habitId))
    if (!wanted.length) return
    const rows = await this.logs.stored(tx, unique(wanted.map((change) => change.habitId)), unique(wanted.map((change) => change.date)).map(toDay))
    const stored = new Map(rows.map((row) => [logKey(row.habitId, dayOf(row.date)), row]))
    const created: { habitId: string; date: Date; userId: string; value: number; updatedAt: Date }[] = []
    for (const change of wanted) {
      const action = decide(change, stored.get(logKey(change.habitId, change.date)), userId, true)
      if (action === 'skip') continue
      const key = { habitId: change.habitId, date: toDay(change.date) }
      if (change.deleted) await this.logs.write(tx, key, { deleted: true, updatedAt: change.updatedAt })
      else if (action === 'create') created.push({ ...key, userId, value: change.value, updatedAt: change.updatedAt })
      else await this.logs.write(tx, key, { value: change.value, updatedAt: change.updatedAt })
    }
    if (created.length) await this.logs.create(tx, created)
  }

  /** A challenge keeps its habit only if that habit is the user's. */
  private async applyChallenges(tx: Db, userId: string, changes: ChallengeChange[]) {
    if (!changes.length) return
    const stored = new Map((await this.challenges.stored(tx, changes.map((change) => change.id))).map((row) => [row.id, row]))
    const linked = unique(changes.flatMap((change) => (!change.deleted && change.habitId ? [change.habitId] : [])))
    const ownHabits = linked.length ? await this.habits.ownIds(tx, userId, linked, false) : new Set<string>()
    const created: ChallengeData[] = []
    for (const change of changes) {
      const action = decide(change, stored.get(change.id), userId)
      if (action === 'skip') continue
      if (change.deleted) {
        await this.challenges.markDeleted(tx, change.id, change.updatedAt)
        continue
      }
      const { deleted: _, habitId, startDate, completedDates, ...fields } = change
      const challenge = {
        ...fields,
        habitId: habitId && ownHabits.has(habitId) ? habitId : null,
        startDate: toDay(startDate),
        completedDates: completedDates.map(toDay),
      }
      if (action === 'create') created.push(challenge)
      else await this.challenges.replace(tx, challenge)
    }
    if (created.length) await this.challenges.create(tx, userId, created)
  }
}
