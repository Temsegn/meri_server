import { Controller, Get } from '@nestjs/common'
import { CurrentUser, type AuthUser } from '../../../common/decorators/auth.decorators'
import { SyncService } from '../../synchronization/sync/sync.service'
import { memoryCategories, type MemoryFact } from './memory.collections'

@Controller('memory')
export class MemoryController {
  constructor(private readonly sync: SyncService) {}

  /** Everything Meri knows about the user, grouped by category. */
  @Get()
  async list(@CurrentUser() user: AuthUser) {
    const facts = (await this.sync.live<MemoryFact>(user.userId, 'memories')).map((r) => r.data)
    return {
      total: facts.length,
      groups: memoryCategories
        .map((category) => ({ category, items: facts.filter((f) => f.category === category) }))
        .filter((g) => g.items.length),
    }
  }
}
