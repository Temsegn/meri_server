import { Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common'
import { PrismaClient } from '@prisma/client'
import { env } from '../config/env'

/** DATABASE_URL with this process's pool size and wait, unless the URL already sets them. */
export function pooledUrl(url: string, size = env.DB_POOL_SIZE, timeoutSeconds = env.DB_POOL_TIMEOUT_SECONDS) {
  const parsed = new URL(url)
  if (!parsed.searchParams.has('connection_limit')) parsed.searchParams.set('connection_limit', String(size))
  if (!parsed.searchParams.has('pool_timeout')) parsed.searchParams.set('pool_timeout', String(timeoutSeconds))
  return parsed.toString()
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnApplicationShutdown {
  constructor() {
    // In a rush, transactions queue for a connection. Wait as long as plain queries do, not Prisma's default 2 s.
    super({
      datasources: { db: { url: pooledUrl(env.DATABASE_URL) } },
      transactionOptions: { maxWait: env.DB_POOL_TIMEOUT_SECONDS * 1_000, timeout: 15_000 },
    })
  }

  async onModuleInit() {
    await this.$connect()
  }

  /** The last shutdown step: Nest calls it after the HTTP server closed and the job queue finished its running jobs. */
  async onApplicationShutdown() {
    await this.$disconnect()
  }
}
