import { Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { deleteTombstones } from '../../../core/sync/sync.service'

const taskFields = {
  id: true,
  title: true,
  date: true,
  time: true,
  priority: true,
  category: true,
  description: true,
  reminder: true,
  important: true,
  done: true,
  updatedAt: true,
  revision: true,
  deletedAt: true,
} as const

export type TaskData = Omit<Prisma.TaskUncheckedCreateInput, 'userId' | 'revision' | 'deletedAt'>

/** The only code that touches the Task table. */
@Injectable()
export class TaskRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Whatever exists under these ids, whoever owns it: the caller decides, and never reveals someone else's. */
  stored(db: Db, ids: string[]) {
    return db.task.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true, updatedAt: true, deletedAt: true } })
  }

  async create(db: Db, userId: string, tasks: TaskData[]) {
    await db.task.createMany({ data: tasks.map((task) => ({ ...task, userId })) })
  }

  async replace(db: Db, { id, ...data }: TaskData) {
    await db.task.update({ where: { id }, data })
  }

  async markDeleted(db: Db, id: string, updatedAt: Date) {
    await db.task.update({ where: { id }, data: { updatedAt, deletedAt: new Date() } })
  }

  changedSince(userId: string, since: number, take: number) {
    return this.prisma.task.findMany({ where: { userId, revision: { gt: since } }, orderBy: { revision: 'asc' }, take, select: taskFields })
  }

  prune(db: Db, before: Date) {
    return deleteTombstones(db, 'Task', before)
  }
}
