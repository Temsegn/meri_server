import { Injectable } from '@nestjs/common'
import type { AccessUser } from '../../../core/access/access'
import { AuditService } from '../../../core/audit/audit.service'
import type { Db } from '../../../core/database/db'
import { HISTORY_SIZE } from '../constants/wallet.constants'
import { WalletErrors } from '../constants/wallet.errors'
import { UsersService } from '../../users/services/users.service'
import type { ListWithdrawalsQuery, ResolveWithdrawalDto } from '../dto/wallet.dto'
import { WithdrawalRepository } from '../repositories/withdrawal.repository'
import { WithdrawalsService } from './withdrawals.service'

/** Super admins settling payouts Chapa never answered about. Every decision is audited with its reason. */
@Injectable()
export class AdminWithdrawalsService {
  constructor(
    private readonly withdrawals: WithdrawalRepository,
    private readonly payouts: WithdrawalsService,
    private readonly users: UsersService,
    private readonly audit: AuditService,
  ) {}

  async list({ cursor, ...where }: ListWithdrawalsQuery) {
    const rows = await this.withdrawals.list(where, cursor, HISTORY_SIZE + 1)
    const page = rows.slice(0, HISTORY_SIZE)
    const names = await this.users.names(page.map((row) => row.userId))
    return {
      items: page.map((row) => ({ ...row, userName: names.get(row.userId) ?? null })),
      nextCursor: rows.length > HISTORY_SIZE ? page[page.length - 1].id : null,
    }
  }

  async resolve(admin: AccessUser, id: string, { outcome, reason }: ResolveWithdrawalDto) {
    const withdrawal = await this.withdrawals.find(id)
    if (!withdrawal) throw WalletErrors.notFound()
    const { userId, amountSantim } = withdrawal
    const audited = (tx: Db) => this.audit.record({ actorId: admin.userId, action: 'withdrawals.resolve', targetId: id, detail: { outcome, reason, userId, amountSantim } }, tx)
    const settled = await this.payouts.settle(id, ['sending', 'sent', 'review'], outcome, audited)
    if (!settled) throw WalletErrors.settled()
    return settled
  }
}
