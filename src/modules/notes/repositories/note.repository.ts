import { Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { deleteTombstones } from '../../../core/sync/sync.service'

const noteFields = {
  id: true,
  title: true,
  content: true,
  category: true,
  folder: true,
  tags: true,
  pinned: true,
  favorite: true,
  checklist: true,
  createdAt: true,
  updatedAt: true,
  revision: true,
  deletedAt: true,
} as const

export type NoteData = Omit<Prisma.NoteUncheckedCreateInput, 'userId' | 'revision' | 'deletedAt'>

/** The only code that touches the Note table. */
@Injectable()
export class NoteRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Whatever exists under these ids, whoever owns it: the caller decides, and never reveals someone else's. */
  stored(db: Db, ids: string[]) {
    return db.note.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true, updatedAt: true, deletedAt: true } })
  }

  async create(db: Db, userId: string, notes: NoteData[]) {
    await db.note.createMany({ data: notes.map((note) => ({ ...note, userId })) })
  }

  async replace(db: Db, { id, ...data }: NoteData) {
    await db.note.update({ where: { id }, data })
  }

  /** The text goes at once; only the id stays, so other phones learn it was deleted. */
  async markDeleted(db: Db, id: string, updatedAt: Date) {
    await db.note.update({ where: { id }, data: { updatedAt, deletedAt: new Date(), title: '', content: '', tags: [], checklist: [], folder: null } })
  }

  changedSince(userId: string, since: number, take: number) {
    return this.prisma.note.findMany({ where: { userId, revision: { gt: since } }, orderBy: { revision: 'asc' }, take, select: noteFields })
  }

  prune(db: Db, before: Date) {
    return deleteTombstones(db, 'Note', before)
  }
}
