import { Injectable } from '@nestjs/common'
import { dayOf, toDay } from '../../../common/time/day'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { assertPushSize, decide, entries, pullPage, SYNC_LIMITS } from '../../../core/sync/sync'
import { SyncService } from '../../../core/sync/sync.service'
import { TASKS_SCOPE } from '../constants/tasks.constants'
import type { PushChangesDto, ReviewChange, TaskChange } from '../dto/tasks.dto'
import { reviewView, taskView } from '../dto/tasks.view'
import { DailyReviewRepository, type ReviewAnswers } from '../repositories/daily-review.repository'
import { type TaskData, TaskRepository } from '../repositories/task.repository'

/** Keeps a user's daily plan (tasks and end-of-day reviews) the same on all their phones, by core/sync's rules. */
@Injectable()
export class TasksSyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: SyncService,
    private readonly tasks: TaskRepository,
    private readonly reviews: DailyReviewRepository,
  ) {}

  async pull(userId: string, since: number) {
    await this.sync.assertFresh(TASKS_SCOPE, since)
    const take = SYNC_LIMITS.page + 1
    const [tasks, reviews] = await Promise.all([this.tasks.changedSince(userId, since, take), this.reviews.changedSince(userId, since, take)])
    return pullPage(since, { tasks: entries(tasks, taskView), reviews: entries(reviews, reviewView) })
  }

  /** All or nothing. */
  async push(userId: string, changes: PushChangesDto) {
    assertPushSize(changes.tasks, changes.reviews)
    await this.prisma.$transaction(async (tx) => {
      await this.sync.lockUser(tx, TASKS_SCOPE, userId)
      await this.applyTasks(tx, userId, changes.tasks)
      await this.applyReviews(tx, userId, changes.reviews)
    })
  }

  private async applyTasks(tx: Db, userId: string, changes: TaskChange[]) {
    if (!changes.length) return
    const stored = new Map((await this.tasks.stored(tx, changes.map((change) => change.id))).map((row) => [row.id, row]))
    const created: TaskData[] = []
    for (const change of changes) {
      const action = decide(change, stored.get(change.id), userId)
      if (action === 'skip') continue
      if (change.deleted) {
        await this.tasks.markDeleted(tx, change.id, change.updatedAt)
        continue
      }
      const { deleted: _, date, time, category, description, ...fields } = change
      const task = { ...fields, date: toDay(date), time: time ?? null, category: category ?? null, description: description ?? null }
      if (action === 'create') created.push(task)
      else await this.tasks.replace(tx, task)
    }
    if (created.length) await this.tasks.create(tx, userId, created)
  }

  /** A review is the day's, so writing a deleted day again brings it back. */
  private async applyReviews(tx: Db, userId: string, changes: ReviewChange[]) {
    if (!changes.length) return
    const rows = await this.reviews.stored(tx, userId, changes.map((change) => toDay(change.date)))
    const stored = new Map(rows.map((row) => [dayOf(row.date), row]))
    const created: (ReviewAnswers & { date: Date; updatedAt: Date })[] = []
    for (const change of changes) {
      const action = decide(change, stored.get(change.date), userId, true)
      if (action === 'skip') continue
      const key = { userId, date: toDay(change.date) }
      if (change.deleted) {
        await this.reviews.write(tx, key, { deleted: true, updatedAt: change.updatedAt })
        continue
      }
      const { deleted: _, date: __, ...answers } = change
      if (action === 'create') created.push({ ...answers, date: key.date })
      else await this.reviews.write(tx, key, answers)
    }
    if (created.length) await this.reviews.create(tx, userId, created)
  }
}
