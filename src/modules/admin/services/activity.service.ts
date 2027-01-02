import { Injectable } from '@nestjs/common'
import type { AuditLog, Prisma } from '@prisma/client'
import { UsersService } from '../../users/services/users.service'
import { areaOf } from '../constants/activity'
import type { ListAuditQuery } from '../dto/overview.dto'
import { AuditRepository } from '../repositories/audit.repository'

const PAGE_SIZE = 50

/** The people an action was about: one user, or those a message was sent to. */
const aboutWhom = ({ targetId, detail }: AuditLog) => {
  const { userId, userIds } = (detail ?? {}) as Prisma.JsonObject & { userId?: string; userIds?: string[] }
  return userIds ?? [userId ?? targetId ?? null]
}

/** What admins changed, with names. */
@Injectable()
export class ActivityService {
  constructor(
    private readonly audit: AuditRepository,
    private readonly users: UsersService,
  ) {}

  async list({ cursor, ...filter }: ListAuditQuery) {
    const [rows, counts] = await Promise.all([this.audit.list(filter, cursor, PAGE_SIZE + 1), this.audit.counts(filter)])
    const page = rows.slice(0, PAGE_SIZE)
    return { items: await this.named(page), nextCursor: rows.length > PAGE_SIZE ? page[page.length - 1].id : null, counts }
  }

  async named(rows: AuditLog[]) {
    const names = await this.users.names(rows.flatMap((row) => [row.actorId, ...aboutWhom(row)]))
    return rows.map((row) => ({
      ...row,
      area: areaOf(row.action),
      actorName: names.get(row.actorId) ?? null,
      /** The users it was about, when it was about users. */
      people: aboutWhom(row).flatMap((id) => (id && names.get(id)) || []),
    }))
  }
}
