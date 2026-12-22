import { Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

export const challengeFields = {
  id: true,
  title: true,
  duration: true,
  startDate: true,
  habitId: true,
  completedDates: true,
  updatedAt: true,
  revision: true,
  deletedAt: true,
} as const

export type ChallengeData = Omit<Prisma.ChallengeUncheckedCreateInput, 'userId' | 'revision' | 'deletedAt'> & { completedDates: Date[] }

/** The only code that touches the Challenge table. */
@Injectable()
export class ChallengeRepository {
  constructor(private readonly prisma: PrismaService) {}

  stored(db: Db, ids: string[]) {
    return db.challenge.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true, updatedAt: true, deletedAt: true } })
  }

  async create(db: Db, userId: string, challenges: ChallengeData[]) {
    await db.challenge.createMany({ data: challenges.map((challenge) => ({ ...challenge, userId })) })
  }

  async replace(db: Db, { id, ...data }: ChallengeData) {
    await db.challenge.update({ where: { id }, data })
  }

  async markDeleted(db: Db, id: string, updatedAt: Date) {
    await db.challenge.update({ where: { id }, data: { updatedAt, deletedAt: new Date() } })
  }

  changedSince(userId: string, since: number, take: number) {
    return this.prisma.challenge.findMany({ where: { userId, revision: { gt: since } }, orderBy: { revision: 'asc' }, take, select: challengeFields })
  }

  async prune(db: Db, before: Date) {
    const [row] = await db.$queryRaw<{ top: bigint | null }[]>`
      WITH gone AS (DELETE FROM "Challenge" WHERE "deletedAt" < ${before} RETURNING revision) SELECT max(revision) AS top FROM gone`
    return row.top
  }
}
