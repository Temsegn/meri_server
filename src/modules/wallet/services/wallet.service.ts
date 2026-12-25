import { Injectable } from '@nestjs/common'
import type { WalletEntryKind } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { HISTORY_SIZE } from '../constants/wallet.constants'
import { WalletEntryRepository } from '../repositories/wallet-entry.repository'

/** A user's ETB balance. Other modules add money only through `credit`, inside their own transaction. */
@Injectable()
export class WalletService {
  constructor(private readonly entries: WalletEntryRepository) {}

  /** `source` names the cause; crediting the same cause again does nothing and returns false. */
  credit(tx: Db, userId: string, amountSantim: number, kind: WalletEntryKind, source: string) {
    return this.entries.add(tx, { userId, amountSantim, kind, source })
  }

  async summary(userId: string) {
    const [balanceSantim, entries] = await Promise.all([this.entries.balance(userId), this.entries.latest(userId, HISTORY_SIZE)])
    return { balanceSantim, entries }
  }
}
