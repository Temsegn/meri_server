import { Module } from '@nestjs/common'
import { NotesController } from './controllers/notes.controller'
import { PruneDeletedNotesJob } from './jobs/prune-deleted-notes.job'
import { NoteRepository } from './repositories/note.repository'
import { NotesSyncService } from './services/notes-sync.service'

@Module({ controllers: [NotesController], providers: [NoteRepository, NotesSyncService, PruneDeletedNotesJob] })
export class NotesModule {}
