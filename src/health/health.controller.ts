import { Controller, Get, HttpStatus } from '@nestjs/common'
import { SkipThrottle } from '@nestjs/throttler'
import { Public } from '../common/decorators/auth.decorators'
import { fail } from '../common/utils/errors'
import { PrismaService } from '../core/database/prisma.service'

/** Liveness lives at GET /health (ShopController). Readiness also checks the database, for load balancers. */
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /** Liveness: the process is up (Render and Docker health checks). */
  @Public()
  @Get()
  live() {
    return { ok: true }
  }

  @Public()
  @Get('ready')
  async ready() {
    const started = Date.now()
    try {
      await Promise.race([
        this.prisma.$queryRaw`SELECT 1`,
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3_000)),
      ])
    } catch {
      fail(HttpStatus.SERVICE_UNAVAILABLE, 'NOT_READY', 'Database is not reachable.')
    }
    return { ok: true, db: 'up', dbMs: Date.now() - started, uptimeSeconds: Math.round(process.uptime()) }
  }
}
