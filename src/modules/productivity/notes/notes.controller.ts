import { Controller, Get, Param } from '@nestjs/common'
import { CurrentUser, type AuthUser } from '../../../common/decorators/auth.decorators'
import { notFound } from '../../../common/utils/errors'
import { SyncService } from '../../synchronization/sync/sync.service'
import type { Note } from './notes.collections'

const excerpt = (content: string) => (content.length > 200 ? `${content.slice(0, 200)}…` : content)

@Controller('notes')
export class NotesController {
  constructor(private readonly sync: SyncService) {}

  /** Note list: pinned first, then most recently edited. Content is shortened; open one note for all of it. */
  @Get()
  async list(@CurrentUser() user: AuthUser) {
    const notes = (await this.sync.live<Note>(user.userId, 'notes')).map((r) => r.data)
    notes.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
    return {
      items: notes.map(({ content, checklist, ...note }) => ({
        ...note,
        excerpt: excerpt(content),
        checklist: checklist ? { done: checklist.filter((c) => c.done).length, total: checklist.length } : undefined,
      })),
    }
  }

  @Get(':id')
  async one(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const [note] = await this.sync.live<Note>(user.userId, 'notes', [id])
    return note?.data ?? notFound('Note')
  }
}
