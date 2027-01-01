import { Injectable } from '@nestjs/common'
import type { AiUsageKind } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { lock } from '../../../core/database/locks'
import { PrismaService } from '../../../core/database/prisma.service'
import { SettingsService } from '../../settings/services/settings.service'
import { SubscriptionsService } from '../../subscriptions/services/subscriptions.service'
import { TRANSCRIPTIONS_PER_DAY } from '../constants/ai.constants'
import { AiErrors } from '../constants/ai.errors'
import { AiUsageRepository } from '../repositories/ai-usage.repository'

/** What the user has left. `period`: free questions are counted in total, Premium ones by day (and month, if set). */
export type AiAllowance = { premium: boolean; period: 'total' | 'day' | 'month'; limit: number; used: number; remaining: number }

const ADDIS_MS = 3 * 3_600_000
/** Midnight in Addis Ababa (UTC+3) of today, or of the 1st of this month. */
const startOf = (period: 'day' | 'month') => {
  const addis = new Date(Date.now() + ADDIS_MS)
  return new Date(Date.UTC(addis.getUTCFullYear(), addis.getUTCMonth(), period === 'day' ? addis.getUTCDate() : 1) - ADDIS_MS)
}

/**
 * How much each user may ask. A request takes its place before Google is called, one at a time for each user, so many
 * at once can't pass the limit; if it then fails, the place is given back.
 */
@Injectable()
export class AiLimitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly usage: AiUsageRepository,
    private readonly settings: SettingsService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  async allowance(userId: string, db: Db = this.prisma): Promise<AiAllowance> {
    const [{ aiFreeAsks, aiPremiumPerDay, aiPremiumPerMonth }, { premium }] = await Promise.all([this.settings.current(), this.subscriptions.status(userId)])
    const of = (period: AiAllowance['period'], limit: number, used: number) => ({ premium, period, limit, used, remaining: Math.max(0, limit - used) })
    if (!premium) return of('total', aiFreeAsks, await this.usage.count(userId, 'ask', undefined, db))
    const day = of('day', aiPremiumPerDay, await this.usage.count(userId, 'ask', startOf('day'), db))
    if (aiPremiumPerMonth === null) return day
    const month = of('month', aiPremiumPerMonth, await this.usage.count(userId, 'ask', startOf('month'), db))
    return month.remaining < day.remaining ? month : day
  }

  /** Runs `work` if the user has something left, and counts it only if it succeeds. */
  async use<T extends { inputTokens: number; outputTokens: number }>(userId: string, kind: AiUsageKind, work: () => Promise<T>): Promise<T> {
    const id = await this.prisma.$transaction(async (tx) => {
      await lock(tx, `ai:${userId}`)
      const { remaining, period } = await this.allowance(userId, tx)
      if (!remaining) throw { total: AiErrors.freeLimit, day: AiErrors.dayLimit, month: AiErrors.monthLimit }[period]()
      if (kind === 'transcription' && (await this.usage.count(userId, kind, startOf('day'), tx)) >= TRANSCRIPTIONS_PER_DAY) throw AiErrors.speechLimit()
      return this.usage.add(tx, userId, kind)
    })
    try {
      const result = await work()
      await this.usage.finish(id, { inputTokens: result.inputTokens, outputTokens: result.outputTokens })
      return result
    } catch (error) {
      await this.usage.remove(id)
      throw error
    }
  }
}
