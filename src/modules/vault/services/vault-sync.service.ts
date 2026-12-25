import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'
import { decide, entries, pullPage } from '../../../core/sync/sync'
import { SyncService } from '../../../core/sync/sync.service'
import { VAULT_SCOPE } from '../constants/vault.constants'
import type { PushChangesDto } from '../dto/vault.dto'
import { vaultView } from '../dto/vault.view'
import { VaultRepository } from '../repositories/vault.repository'

/** Keeps a user's encrypted vault the same on all their phones: the newest save wins, as a whole. */
@Injectable()
export class VaultSyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: SyncService,
    private readonly vaults: VaultRepository,
  ) {}

  async pull(userId: string, since: number) {
    const { vault, ...page } = pullPage(since, { vault: entries(await this.vaults.changedSince(userId, since), vaultView) })
    return { ...page, vault: vault[0] ?? null }
  }

  /** A removed vault comes back when saved again, as after a forgotten master password. */
  async push(userId: string, { vault: change }: PushChangesDto) {
    await this.prisma.$transaction(async (tx) => {
      await this.sync.lockUser(tx, VAULT_SCOPE, userId)
      const action = decide(change, (await this.vaults.stored(tx, userId)) ?? undefined, userId, true)
      if (action === 'skip') return
      if (change.deleted) await this.vaults.remove(tx, userId, change.updatedAt)
      else {
        const { deleted: _, ...blob } = change
        await this.vaults.save(tx, userId, blob)
      }
    })
  }
}
