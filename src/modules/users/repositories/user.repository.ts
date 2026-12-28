import { Injectable } from '@nestjs/common'
import type { Calendar, Language, Prisma } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

/** The profile: everything a user record holds that the user may see. */
const profile = { id: true, name: true, phone: true, role: true, email: true, language: true, calendar: true, createdAt: true } as const
/** What a super admin sees: the profile and the account's state. */
const account = { ...profile, deletedAt: true, suspendedAt: true, suspendReason: true } as const
/** Signed in or signing in: neither deleted nor suspended. */
const usable = { deletedAt: null, suspendedAt: null } as const

/** The only code that touches the User table. */
@Injectable()
export class UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** A usable account; deleted and suspended ones are not found. */
  find(where: { id: string } | { email: string }) {
    return this.prisma.user.findUnique({ where: { ...where, ...usable }, select: profile })
  }

  /** A deleted or suspended account with this email, with its state. */
  findUnusable(email: string) {
    return this.prisma.user.findFirst({
      where: { email, OR: [{ deletedAt: { not: null } }, { suspendedAt: { not: null } }] },
      select: { id: true, name: true, role: true, deletedAt: true, suspendedAt: true, suspendReason: true },
    })
  }

  findAccount(id: string) {
    return this.prisma.user.findUnique({ where: { id }, select: account })
  }

  /** Usable app users (no admins) in id order, for walking every account in batches. */
  async appUserIds(filter: { language?: Language; after?: string }, take: number) {
    const rows = await this.prisma.user.findMany({
      where: { ...usable, role: 'USER', language: filter.language, id: filter.after ? { gt: filter.after } : undefined },
      orderBy: { id: 'asc' },
      take,
      select: { id: true },
    })
    return rows.map((row) => row.id)
  }

  /** App users, newest first, 50 at a time. `after` is the last id of the previous page. */
  list(filter: { search?: string; after?: string }, take: number) {
    const where: Prisma.UserWhereInput = { role: 'USER' }
    // Text that looks like a phone number (0911…, +251 911…) searches numbers; anything else names and emails.
    if (filter.search && /^[\d\s+()-]+$/.test(filter.search)) {
      where.phone = { contains: filter.search.replace(/\D/g, '').replace(/^(251|0)/, '') }
    } else if (filter.search) {
      where.OR = [{ name: { contains: filter.search, mode: 'insensitive' } }, { email: { contains: filter.search.toLowerCase() } }]
    }
    return this.prisma.user.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      ...(filter.after ? { cursor: { id: filter.after }, skip: 1 } : {}),
      select: { id: true, name: true, email: true, phone: true, createdAt: true, deletedAt: true, suspendedAt: true },
    })
  }

  listAdmins() {
    return this.prisma.user.findMany({
      where: { role: 'SUPER_ADMIN', deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, email: true, phone: true, createdAt: true },
    })
  }

  async isAdmin(db: Db, id: string) {
    return (await db.user.count({ where: { id, role: 'SUPER_ADMIN', deletedAt: null } })) === 1
  }

  countAdmins(db: Db) {
    return db.user.count({ where: { role: 'SUPER_ADMIN', deletedAt: null } })
  }

  create(db: Db, data: { email: string; name: string }) {
    return db.user.create({ data, select: profile })
  }

  createAdmin(db: Db, data: { email: string; name: string }) {
    return db.user.create({ data: { ...data, role: 'SUPER_ADMIN' }, select: profile })
  }

  findRemovedAdmin(db: Db, email: string) {
    return db.user.findFirst({ where: { email, role: 'SUPER_ADMIN', deletedAt: { not: null } }, select: { id: true } })
  }

  /** A removed super admin invited again: back, with the invite's name. */
  reinstateAdmin(db: Db, id: string, data: { name: string }) {
    return db.user.update({ where: { id }, data: { ...data, deletedAt: null }, select: profile })
  }

  update(id: string, data: { name?: string; language?: Language; calendar?: Calendar; phone?: string | null }) {
    return this.prisma.user.update({ where: { id, ...usable }, data, select: profile })
  }

  changeEmail(db: Db, id: string, email: string) {
    return db.user.update({ where: { id, ...usable }, data: { email }, select: profile })
  }

  /** A re-invited admin may come with a new name. */
  updateAdmin(db: Db, id: string, data: { name: string }) {
    return db.user.update({ where: { id }, data, select: profile })
  }

  /** Marks the account deleted; the data stays. False when it already was. */
  async softDelete(db: Db, id: string) {
    const { count } = await db.user.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } })
    return count === 1
  }

  restore(db: Db, id: string) {
    return db.user.update({ where: { id }, data: { deletedAt: null }, select: profile })
  }

  setSuspension(db: Db, id: string, reason: string | null) {
    return db.user.update({ where: { id }, data: { suspendedAt: reason ? new Date() : null, suspendReason: reason }, select: account })
  }
}
