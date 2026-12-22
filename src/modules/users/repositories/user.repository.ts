import { Injectable } from '@nestjs/common'
import type { Calendar, Language } from '@prisma/client'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

/** The profile: everything a user record holds that the user may see. */
const profile = { id: true, name: true, phone: true, role: true, email: true, language: true, calendar: true, createdAt: true } as const

/** The only code that touches the User table. Deleted accounts are invisible except to findDeleted and restore. */
@Injectable()
export class UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  find(where: { id: string } | { phone: string } | { email: string }) {
    return this.prisma.user.findUnique({ where: { ...where, deletedAt: null }, select: profile })
  }

  findDeleted(phone: string) {
    return this.prisma.user.findFirst({ where: { phone, deletedAt: { not: null } }, select: { id: true, name: true } })
  }

  create(db: Db, data: { phone: string; name: string }) {
    return db.user.create({ data, select: profile })
  }

  createAdmin(db: Db, data: { email: string; phone: string; name: string }) {
    return db.user.create({ data: { ...data, role: 'SUPER_ADMIN' }, select: profile })
  }

  update(id: string, data: { name?: string; language?: Language; calendar?: Calendar }) {
    return this.prisma.user.update({ where: { id, deletedAt: null }, data, select: profile })
  }

  changePhone(db: Db, id: string, phone: string) {
    return db.user.update({ where: { id, deletedAt: null }, data: { phone }, select: profile })
  }

  /** A re-invited admin may come with a new name or phone. */
  updateAdmin(db: Db, id: string, data: { phone: string; name: string }) {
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
}
