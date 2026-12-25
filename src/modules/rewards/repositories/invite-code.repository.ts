import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'

/** The only code that touches the InviteCode table. */
@Injectable()
export class InviteCodeRepository {
  constructor(private readonly prisma: PrismaService) {}

  ofUser(userId: string) {
    return this.prisma.inviteCode.findUnique({ where: { userId }, select: { code: true } })
  }

  owner(code: string) {
    return this.prisma.inviteCode.findUnique({ where: { code }, select: { userId: true } })
  }

  /** Returns whether it was saved: false if the user already has a code or the code is taken. */
  async create(userId: string, code: string) {
    const { count } = await this.prisma.inviteCode.createMany({ data: [{ userId, code }], skipDuplicates: true })
    return count === 1
  }
}
