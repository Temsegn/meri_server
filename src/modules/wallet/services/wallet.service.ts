import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { HISTORY_SIZE } from '../constants/wallet.constants'
import { PlatformEntryRepository } from '../repositories/platform-entry.repository'
import { WalletEntryRepository } from '../repositories/wallet-entry.repository'
import { WalletCheck } from './wallet-check.service'

/** A user's ETB balance. Other modules add money only through `credit`, inside their own transaction. */
@Injectable()
export class WalletService {
  constructor(
    private readonly entries: WalletEntryRepository,
    private readonly check: WalletCheck,
    private readonly platform: PlatformEntryRepository,
  ) {}

  /**
   * Money earned elsewhere, paid out of the platform balance in the same transaction. `source` names the cause;
   * crediting the same cause again does nothing and returns false.
   */
  async credit(tx: Db, userId: string, amountSantim: number, kind: 'invite_reward' | 'youtube_reward', source: string) {
    if (!(await this.entries.add(tx, { userId, amountSantim, kind, source }))) return false
    await this.platform.add(tx, { kind, amountSantim: -amountSantim, source, userId })
    return true
  }

  /** The balance, cross-checked entry by entry; `verified: false` means it is held for review and can't be withdrawn. */
  async summary(userId: string) {
    const [check, entries] = await Promise.all([this.check.run(userId), this.entries.latest(userId, HISTORY_SIZE)])
    return { balanceSantim: check.balanceSantim, verified: check.ok, entries }
  }
}
