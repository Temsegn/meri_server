import { Controller, Get, HttpStatus } from '@nestjs/common'
import { SkipThrottle } from '@nestjs/throttler'
import { PrismaService } from '../database/prisma.service'
import { Public } from '../access/access'
import { AppError } from '../http/app-error'

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /** For the platform's health check: 200 only when the database answers. */
  @Public()
  @SkipThrottle()
  @Get()
  async check() {
    try {
      await this.prisma.$queryRaw`SELECT 1`
    } catch {
      throw new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'DATABASE_DOWN', 'The database is not reachable.')
    }
    return { status: 'ok' }
  }
}
