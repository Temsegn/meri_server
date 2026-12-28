import { Injectable, type OnModuleDestroy } from '@nestjs/common'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { Registry } from './metrics'

/**
 * What Prometheus scrapes from each instance: requests by route and status, their latency (P50/P95/P99 come from the
 * histogram in Grafana), background jobs, and the process itself. Labels use route patterns, never raw paths, so ids
 * can't create unbounded series.
 */
@Injectable()
export class MetricsService implements OnModuleDestroy {
  private readonly registry = new Registry()
  private readonly loopDelay = monitorEventLoopDelay({ resolution: 20 })

  constructor() {
    this.registry.counter('meri_http_requests_total', 'HTTP requests answered, by method, route and status.')
    this.registry.histogram('meri_http_request_duration_seconds', 'Time to answer HTTP requests, by method and route.')
    this.registry.counter('meri_jobs_total', 'Background jobs run, by type and outcome (done, retry, failed).')
    this.registry.histogram('meri_job_duration_seconds', 'Time to run background jobs, by type.')
    this.loopDelay.enable()
  }

  onModuleDestroy() {
    this.loopDelay.disable()
  }

  request(method: string, route: string, status: number, seconds: number) {
    this.registry.inc('meri_http_requests_total', { method, route, status: String(status) })
    this.registry.observe('meri_http_request_duration_seconds', { method, route }, seconds)
  }

  job(type: string, outcome: 'done' | 'retry' | 'failed', seconds: number) {
    this.registry.inc('meri_jobs_total', { type, outcome })
    this.registry.observe('meri_job_duration_seconds', { type }, seconds)
  }

  render(gauges: Record<string, [text: string, value: number]>) {
    const memory = process.memoryUsage()
    const text = this.registry.render({
      ...gauges,
      meri_event_loop_delay_p99_seconds: ['Event loop delay, 99th percentile since the last scrape.', this.loopDelay.percentile(99) / 1e9],
      meri_process_resident_memory_bytes: ['Resident memory of this process.', memory.rss],
      meri_process_heap_used_bytes: ['V8 heap in use.', memory.heapUsed],
      meri_process_uptime_seconds: ['Seconds since this process started.', process.uptime()],
    })
    this.loopDelay.reset()
    return text
  }
}
