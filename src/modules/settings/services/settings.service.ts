import { Injectable } from '@nestjs/common'
import type { AppSettings } from '@prisma/client'
import type { AccessUser } from '../../../core/access/access'
import { AuditService } from '../../../core/audit/audit.service'
import { PrismaService } from '../../../core/database/prisma.service'
import { SETTINGS_CACHE_MS } from '../constants/settings.constants'
import type { UpdateSettingsDto } from '../dto/settings.dto'
import { AppSettingsRepository } from '../repositories/app-settings.repository'

export type Settings = Omit<AppSettings, 'id' | 'youtubeChannelId' | 'youtubeChannelName' | 'sixMonthsPriceSantim' | 'oneYearPriceSantim'>

/**
 * Rewards and limits that super admins set. Read often, changed rarely, so each server keeps a copy for a
 * short while.
 */
@Injectable()
export class SettingsService {
  private cached?: { settings: Settings; until: number }

  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: AppSettingsRepository,
    private readonly audit: AuditService,
  ) {}

  async current(): Promise<Settings> {
    if (this.cached && this.cached.until > Date.now()) return this.cached.settings
    return this.remember(await this.repository.get())
  }

  async update(admin: AccessUser, changes: UpdateSettingsDto) {
    const saved = await this.prisma.$transaction(async (tx) => {
      const before = await this.repository.get(tx)
      const after = await this.repository.update(tx, changes, admin.userId)
      const changed = Object.fromEntries(
        Object.keys(changes).map((key) => [key, { from: before[key as keyof UpdateSettingsDto], to: after[key as keyof UpdateSettingsDto] }]),
      )
      await this.audit.record({ actorId: admin.userId, action: 'settings.update', detail: changed }, tx)
      return after
    })
    return this.remember(saved)
  }

  private remember({ id: _id, youtubeChannelId: _channelId, youtubeChannelName: _channelName, sixMonthsPriceSantim: _six, oneYearPriceSantim: _year, ...settings }: AppSettings) {
    this.cached = { settings, until: Date.now() + SETTINGS_CACHE_MS }
    return settings
  }
}
