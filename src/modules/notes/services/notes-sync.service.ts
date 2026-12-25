import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'
import { assertPushSize, decide, entries, pullPage, SYNC_LIMITS } from '../../../core/sync/sync'
import { SyncService } from '../../../core/sync/sync.service'
import { NOTES_SCOPE } from '../constants/notes.constants'
import type { PushChangesDto } from '../dto/notes.dto'
import { noteView } from '../dto/notes.view'
import { type NoteData, NoteRepository } from '../repositories/note.repository'

/** Keeps a user's notes the same on all their phones, by core/sync's rules. */
@Injectable()
export class NotesSyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: SyncService,
    private readonly notes: NoteRepository,
  ) {}

  async pull(userId: string, since: number) {
    await this.sync.assertFresh(NOTES_SCOPE, since)
    return pullPage(since, { notes: entries(await this.notes.changedSince(userId, since, SYNC_LIMITS.page + 1), noteView) })
  }

  async push(userId: string, { notes: changes }: PushChangesDto) {
    assertPushSize(changes)
    if (!changes.length) return
    await this.prisma.$transaction(async (tx) => {
      await this.sync.lockUser(tx, NOTES_SCOPE, userId)
      const stored = new Map((await this.notes.stored(tx, changes.map((change) => change.id))).map((row) => [row.id, row]))
      const created: NoteData[] = []
      for (const change of changes) {
        const action = decide(change, stored.get(change.id), userId)
        if (action === 'skip') continue
        if (change.deleted) {
          await this.notes.markDeleted(tx, change.id, change.updatedAt)
          continue
        }
        const { deleted: _, folder, ...fields } = change
        const note = { ...fields, folder: folder ?? null }
        if (action === 'create') created.push(note)
        else await this.notes.replace(tx, note)
      }
      if (created.length) await this.notes.create(tx, userId, created)
    })
  }
}
