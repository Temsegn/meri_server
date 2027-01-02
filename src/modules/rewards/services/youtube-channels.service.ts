import { Injectable } from '@nestjs/common'
import type { AccessUser } from '../../../core/access/access'
import { AuditService } from '../../../core/audit/audit.service'
import { PrismaService } from '../../../core/database/prisma.service'
import { lock } from '../../../core/database/locks'
import { lookUpChannel } from '../../../core/google/youtube-page'
import { SUBSCRIBERS_SIZE } from '../constants/rewards.constants'
import { RewardsErrors } from '../constants/rewards.errors'
import type { AddChannelDto, SaveChannelDto } from '../dto/rewards.dto'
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
      const before = await this.channels.find(id)
      const saved = await this.channels.save(tx, id, data)
      const change = !before ? 'added' : before.active === data.active ? 'edited' : data.active ? 'on' : 'off'
      await this.audit.record({ actorId: admin.userId, action: 'rewards.youtube-channel', detail: { channelId: id, ...data, change } }, tx)
      return saved
    })
  }

  async add(admin: AccessUser, { name, link }: AddChannelDto) {
    const found = await lookUpChannel(link)
    if (found === 'bad-link') throw RewardsErrors.badLink()
    if (found === 'not-found') throw RewardsErrors.noSuchChannel()
    if (found === 'unreachable') throw RewardsErrors.lookupFailed()
    return this.prisma.$transaction(async (tx) => {
      await lock(tx, 'youtube-channels')
      const existing = await this.channels.find(found.id)
      if (existing) throw RewardsErrors.channelExists(existing.name)
      const saved = await this.channels.add(tx, { ...found, name })
      await this.audit.record({ actorId: admin.userId, action: 'rewards.youtube-channel', detail: { channelId: found.id, name, change: 'added' } }, tx)
      return saved
    })
  }

  async reorder(admin: AccessUser, ids: string[]) {
    await this.prisma.$transaction(async (tx) => {
      await lock(tx, 'youtube-channels')
      await this.channels.reorder(tx, ids)
      await this.audit.record({ actorId: admin.userId, action: 'rewards.youtube-order' }, tx)
    })
  }

  async subscribers(id: string) {
    if (!(await this.channels.find(id))) throw RewardsErrors.unknownChannel()
    return { items: await this.checks.verified(id, SUBSCRIBERS_SIZE) }
  }
}
