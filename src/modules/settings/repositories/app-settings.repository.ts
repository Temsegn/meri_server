import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import type { UpdateSettingsDto } from '../dto/settings.dto'

const ID = 1

/** The only code that touches the AppSettings table: one row, made by the migration. */
@Injectable()
export class AppSettingsRepository {
  constructor(private readonly prisma: PrismaService) {}

  get(db: Db = this.prisma) {
    return db.appSettings.upsert({ where: { id: ID }, create: { id: ID }, update: {} })
  }

  update(db: Db, changes: UpdateSettingsDto, updatedById: string) {
    return db.appSettings.upsert({ where: { id: ID }, create: { id: ID, ...changes, updatedById }, update: { ...changes, updatedById } })
  }
}
