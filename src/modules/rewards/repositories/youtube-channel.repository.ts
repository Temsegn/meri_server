import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import type { ChannelDetails } from '../../../core/google/google'
import type { SaveChannelDto } from '../dto/rewards.dto'

const ORDER = [{ position: 'asc' as const }, { createdAt: 'asc' as const }]

/** The only code that touches the YoutubeChannel table. */
@Injectable()
export class YoutubeChannelRepository {
  constructor(private readonly prisma: PrismaService) {}

  active() {
    return this.prisma.youtubeChannel.findMany({ where: { active: true }, orderBy: ORDER })
  }

  all() {
    return this.prisma.youtubeChannel.findMany({ orderBy: ORDER })
  }

  find(id: string) {
    return this.prisma.youtubeChannel.findUnique({ where: { id } })
  }

  /** What YouTube says about the channel now; `null` only notes that it was asked. */
  describe(id: string, details: ChannelDetails | null) {
    return this.prisma.youtubeChannel.update({ where: { id }, data: { ...details, detailsAt: new Date() } })
  }

  /** After the last one in the app's order. */
  async add(db: Db, channel: { id: string; name: string } & ChannelDetails) {
    const last = await db.youtubeChannel.aggregate({ _max: { position: true } })
    const detailsAt = channel.handle ? new Date() : null
    return db.youtubeChannel.create({ data: { ...channel, detailsAt, position: (last._max.position ?? -1) + 1 } })
  }

  async reorder(db: Db, ids: string[]) {
    for (const [position, id] of ids.entries()) await db.youtubeChannel.updateMany({ where: { id }, data: { position } })
  }

  save(db: Db, id: string, data: SaveChannelDto) {
    return db.youtubeChannel.upsert({ where: { id }, create: { id, ...data }, update: data })
  }
}
