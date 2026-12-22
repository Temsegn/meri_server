import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common'
import { PrismaClient } from '@prisma/client'

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    // In a rush, transactions queue for a connection. Wait as long as plain queries do (10 s), not Prisma's default 2 s.
    super({ transactionOptions: { maxWait: 10_000, timeout: 15_000 } })
  }

  async onModuleInit() {
    await this.$connect()
  }

  async onModuleDestroy() {
    await this.$disconnect()
  }
}
