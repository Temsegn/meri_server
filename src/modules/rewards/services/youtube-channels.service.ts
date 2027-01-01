import { Injectable } from '@nestjs/common'
import type { AccessUser } from '../../../core/access/access'
import { AuditService } from '../../../core/audit/audit.service'
import { PrismaService } from '../../../core/database/prisma.service'
import { SUBSCRIBERS_SIZE } from '../constants/rewards.constants'
import { RewardsErrors } from '../constants/rewards.errors'
import type { SaveChannelDto } from '../dto/rewards.dto'
import { YoutubeChannelRepository } from '../repositories/youtube-channel.repository'
import { YoutubeCheckRepository } from '../repositories/youtube-check.repository'

/** Super admins: which channels users can follow to earn, and who was verified. */
@Injectable()
export class YoutubeChannelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly channels: YoutubeChannelRepository,
    private readonly checks: YoutubeCheckRepository,
    private readonly audit: AuditService,
  ) {}

  async list() {
    const [channels, counts] = await Promise.all([this.channels.all(), this.checks.verifiedCounts()])
    return { items: channels.map((channel) => ({ ...channel, verified: counts.get(channel.id) ?? 0 })) }
  }

  /** Adds the channel, or changes it. Channels are turned off, never deleted: what users earned stays on record. */
  save(admin: AccessUser, id: string, data: SaveChannelDto) {
    return this.prisma.$transaction(async (tx) => {
      const saved = await this.channels.save(tx, id, data)
      await this.audit.record({ actorId: admin.userId, action: 'rewards.youtube-channel', detail: { channelId: id, ...data } }, tx)
      return saved
    })
  }

  async subscribers(id: string) {
    if (!(await this.channels.find(id))) throw RewardsErrors.unknownChannel()
    return { items: await this.checks.verified(id, SUBSCRIBERS_SIZE) }
  }
}
