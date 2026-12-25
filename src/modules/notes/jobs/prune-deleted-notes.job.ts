import { Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { SyncService } from '../../../core/sync/sync.service'
import { NOTES_SCOPE } from '../constants/notes.constants'
import { NoteRepository } from '../repositories/note.repository'

const DAY_MS = 86_400_000

/** Removes deleted notes after the retention window (see `SyncService.pruneDeleted`). */
@Injectable()
export class PruneDeletedNotesJob implements OnModuleInit {
  private readonly logger = new Logger(PruneDeletedNotesJob.name)

  constructor(
    private readonly jobs: JobQueue,
    private readonly sync: SyncService,
    private readonly notes: NoteRepository,
  ) {}

  onModuleInit() {
    this.jobs.every('notes.prune-deleted', DAY_MS, () => this.run())
  }

  async run() {
    const top = await this.sync.pruneDeleted(NOTES_SCOPE, [(tx, before) => this.notes.prune(tx, before)])
    if (top !== null) this.logger.log(`Removed deleted notes up to revision ${top}.`)
  }
}
