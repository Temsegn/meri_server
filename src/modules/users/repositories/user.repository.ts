import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'

/** Everything a user record holds; safe to send to the user it belongs to. */
const fields = { id: true, name: true, phone: true, role: true, email: true } as const

/** The only code that touches the User table. */
@Injectable()
export class UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  find(where: { id: string } | { phone: string } | { email: string }) {
    return this.prisma.user.findUnique({ where, select: fields })
  }

  create(db: Db, data: { phone: string; name: string }) {
    return db.user.create({ data, select: fields })
  }

  createAdmin(db: Db, data: { email: string; phone: string; name: string }) {
    return db.user.create({ data: { ...data, role: 'SUPER_ADMIN' }, select: fields })
  }

  changePhone(db: Db, id: string, phone: string) {
    return db.user.update({ where: { id }, data: { phone }, select: fields })
  }

  /** A re-invited admin may come with a new name or phone. */
  updateAdmin(db: Db, id: string, data: { phone: string; name: string }) {
    return db.user.update({ where: { id }, data, select: fields })
  }
}
