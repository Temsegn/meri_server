import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { deleteTombstones } from '../../../core/sync/sync.service'

const fileFields = { id: true, name: true, type: true, size: true, folder: true, createdAt: true, updatedAt: true, revision: true, deletedAt: true } as const

export type NewFile = { id: string; name: string; type: string; size: number; folder: string | null; createdAt: Date }

/** The only code that touches the UserFile table. */
@Injectable()
export class UserFileRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Whatever exists under these ids, whoever owns it: the caller decides, and never reveals someone else's. */
  stored(db: Db, ids: string[]) {
    return db.userFile.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true, status: true, size: true, updatedAt: true, deletedAt: true } })
  }

  /** One of the user's files that isn't deleted. */
  own(db: Db, userId: string, id: string) {
    return db.userFile.findFirst({ where: { id, userId, deletedAt: null }, select: { ...fileFields, status: true } })
  }

  /** Bytes the user keeps, uploads in progress included. */
  async usedBytes(db: Db, userId: string) {
    const { _sum } = await db.userFile.aggregate({ where: { userId, deletedAt: null }, _sum: { size: true } })
    return _sum.size ?? 0
  }

  async startUpload(db: Db, userId: string, file: NewFile) {
    await db.userFile.upsert({
      where: { id: file.id },
      create: { ...file, userId, status: 'uploading', updatedAt: file.createdAt },
      update: { ...file, updatedAt: file.createdAt },
    })
  }

  /** Only an upload in progress can be confirmed; returns whether this call confirmed it. */
  async markReady(db: Db, userId: string, id: string) {
    const { count } = await db.userFile.updateMany({ where: { id, userId, status: 'uploading', deletedAt: null }, data: { status: 'ready' } })
    return count === 1
  }

  async rename(db: Db, id: string, data: { name: string; folder: string | null; updatedAt: Date }) {
    await db.userFile.update({ where: { id }, data })
  }

  async markDeleted(db: Db, id: string, updatedAt: Date) {
    await db.userFile.update({ where: { id }, data: { updatedAt, deletedAt: new Date() } })
  }

  /** Phones see a file once its upload is confirmed, and its deletion whatever it was. */
  changedSince(userId: string, since: number, take: number) {
    return this.prisma.userFile.findMany({
      where: { userId, revision: { gt: since }, OR: [{ status: 'ready' }, { deletedAt: { not: null } }] },
      orderBy: { revision: 'asc' },
      take,
      select: fileFields,
    })
  }

  /** An upload never confirmed goes outright, not as a tombstone: no phone ever saw it. Returns whether it went. */
  async removeUnfinished(db: Db, id: string) {
    const { count } = await db.userFile.deleteMany({ where: { id, status: 'uploading' } })
    return count === 1
  }

  prune(db: Db, before: Date) {
    return deleteTombstones(db, 'UserFile', before)
  }
}
