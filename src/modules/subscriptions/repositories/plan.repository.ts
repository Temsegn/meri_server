import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import type { SavePlanDto } from '../dto/plans.dto'

const fields = { id: true, name: true, months: true, priceSantim: true } as const

/** The only code that touches the Plan table. Plans are marked deleted, never removed. */
@Injectable()
export class PlanRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The plans on sale, shortest first. */
  list(db: Db = this.prisma) {
    return db.plan.findMany({ where: { deletedAt: null }, orderBy: [{ months: 'asc' }, { createdAt: 'asc' }], select: fields })
  }

  /** A plan on sale. */
  find(id: string, db: Db = this.prisma) {
    return db.plan.findFirst({ where: { id, deletedAt: null }, select: fields })
  }

  /** Every plan ever sold, for the names on past payments. */
  async names() {
    const rows = await this.prisma.plan.findMany({ select: { id: true, name: true } })
    return new Map(rows.map((row) => [row.id, row.name]))
  }

  create(db: Db, data: SavePlanDto) {
    return db.plan.create({ data, select: fields })
  }

  update(db: Db, id: string, data: SavePlanDto) {
    return db.plan.update({ where: { id }, data, select: fields })
  }

  /** The length of a plan on sale or deleted. */
  async months(db: Db, id: string) {
    return (await db.plan.findUniqueOrThrow({ where: { id }, select: { months: true } })).months
  }

  delete(db: Db, id: string) {
    return db.plan.update({ where: { id }, data: { deletedAt: new Date() }, select: fields })
  }
}
