import { Controller, Get, Header, HttpStatus, Req } from '@nestjs/common'
import { ApiExcludeController } from '@nestjs/swagger'
import { SkipThrottle } from '@nestjs/throttler'
import type { Request } from 'express'
import { timingSafeEqual } from 'node:crypto'
import { Public } from '../access/access'
import { env } from '../config/env'
import { AppError } from '../http/app-error'
import { JobQueue } from '../queue/job-queue.service'
import { MetricsService } from './metrics.service'

const sameText = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** For Prometheus. Off (404) unless METRICS_TOKEN is set; then the scraper sends it as a bearer token. */
@ApiExcludeController()
@Controller('metrics')
export class MetricsController {
  constructor(
    private readonly metrics: MetricsService,
    private readonly jobs: JobQueue,
  ) {}

  @Public()
  @SkipThrottle()
  @Get()
  @Header('content-type', 'text/plain; version=0.0.4')
  async scrape(@Req() req: Request) {
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1] ?? ''
    if (!env.METRICS_TOKEN || !sameText(token, env.METRICS_TOKEN)) throw new AppError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Not found.')
    const jobs = await this.jobs.stats()
    return this.metrics.render({
      meri_jobs_waiting: ['Jobs due now and not yet taken.', jobs.due],
      meri_jobs_scheduled: ['Jobs waiting for a later time (retries, reminders).', jobs.scheduled],
      meri_jobs_failed: ['Jobs that gave up and wait for someone to look at them.', jobs.failed],
      meri_jobs_oldest_due_seconds: ['How long the oldest due job has waited; grows when workers fall behind.', jobs.oldestDueSeconds],
    })
  }
}
