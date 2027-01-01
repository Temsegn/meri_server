import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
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

  save(db: Db, id: string, data: SaveChannelDto) {
    return db.youtubeChannel.upsert({ where: { id }, create: { id, ...data }, update: data })
  }
}
