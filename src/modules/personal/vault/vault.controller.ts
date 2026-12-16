import { Controller, Get, Header } from '@nestjs/common'
import { CurrentUser, type AuthUser } from '../../../common/decorators/auth.decorators'
import { SyncService } from '../../synchronization/sync/sync.service'
import type { VaultEnvelope } from './vault.collections'

@Controller('vault')
export class VaultController {
  constructor(private readonly sync: SyncService) {}

  /** The encrypted vault, exactly as stored. It opens only on a device that knows the master password. */
  @Get()
  @Header('Cache-Control', 'no-store')
  async get(@CurrentUser() user: AuthUser) {
    const [row] = await this.sync.live<VaultEnvelope>(user.userId, 'meta', ['vault'])
    return { vault: row?.data ?? null }
  }
}
