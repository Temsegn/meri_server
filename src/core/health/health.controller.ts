import { type BeforeApplicationShutdown, Controller, Get, HttpStatus } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { SkipThrottle } from '@nestjs/throttler'
import { PrismaService } from '../database/prisma.service'
import { Public } from '../access/access'
import { AppError } from '../http/app-error'

/**
 * GET /health: the platform's check, 200 when the process and database answer.
 * GET /health/live: the process answers (no database), for restarts that shouldn't depend on the database.
 * GET /health/ready: may this instance get traffic? 503 while the database is unreachable or the instance shuts down.
 */
@ApiTags('System')
@Public()
@SkipThrottle()
@Controller('health')
export class HealthController implements BeforeApplicationShutdown {
  private stopping = false

  constructor(private readonly prisma: PrismaService) {}

  beforeApplicationShutdown() {
    this.stopping = true
  }

  @Get()
  check() {
    return this.database()
  }

  @Get('live')
  live() {
    return { status: 'ok' }
  }

  @Get('ready')
  ready() {
    if (this.stopping) throw new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'SHUTTING_DOWN', 'This instance is shutting down.')
    return this.database()
  }

  private async database() {
    try {
      await this.prisma.$queryRaw`SELECT 1`
    } catch {
      throw new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'DATABASE_DOWN', 'The database is not reachable.')
    }
    return { status: 'ok' }
  }
}
