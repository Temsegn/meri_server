import { type BeforeApplicationShutdown, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common'
import { type Job, Prisma } from '@prisma/client'
import { setTimeout as sleep } from 'node:timers/promises'
import { env } from '../config/env'
import { lock } from '../database/locks'
import { PrismaService } from '../database/prisma.service'

type Handler = { run: (payload: unknown) => Promise<void>; maxAttempts: number }
type AddOptions = { tx?: Prisma.TransactionClient; runAt?: Date }

/** Jobs running at once in one process. */
const PARALLEL = 10
/** How often an idle worker looks for new jobs. */
const IDLE_MS = 500
/** A claimed job that isn't finished by then (crashed worker) is picked up again. */
const LEASE = "interval '5 minutes'"

/**
 * Background work stored in Postgres: survives restarts, retries with growing waits, and never runs one job in two
 * places at once (claims use FOR UPDATE SKIP LOCKED). Done jobs are deleted; jobs that keep failing stay with their
 * last error for someone to look at.
 */
@Injectable()
export class JobQueue implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(JobQueue.name)
  private readonly handlers = new Map<string, Handler>()
  private readonly recurring: string[] = []
  private readonly running = new Set<Promise<void>>()
  private loop?: Promise<void>
  private stopping = false

  constructor(private readonly prisma: PrismaService) {}

  /** Registered once per job type, when a module starts. Payloads are JSON: dates arrive as strings. */
  handle<T>(type: string, run: (payload: T) => Promise<void>, options: { maxAttempts?: number } = {}) {
    if (this.handlers.has(type)) throw new Error(`Job type "${type}" has two handlers.`)
    this.handlers.set(type, { run: run as Handler['run'], maxAttempts: options.maxAttempts ?? 8 })
  }

  /** Runs `run` about every `intervalMs`, once across all workers. Each run schedules the next one when it succeeds. */
  every(type: string, intervalMs: number, run: () => Promise<void>) {
    this.handle(type, async () => {
      await run()
      await this.add(type, {}, { runAt: new Date(Date.now() + intervalMs) })
    })
    this.recurring.push(type)
  }

  /** Pass the caller's transaction so the job exists only if the change it belongs to was saved. */
  async add(type: string, payload: Prisma.InputJsonValue, options: AddOptions = {}) {
    await (options.tx ?? this.prisma).job.create({ data: { type, payload, runAt: options.runAt } })
  }

  /** Many jobs of one type in one write, for fan-out work such as a push to each device. */
  async addMany(type: string, payloads: Prisma.InputJsonValue[], options: AddOptions = {}) {
    if (payloads.length) await (options.tx ?? this.prisma).job.createMany({ data: payloads.map((payload) => ({ type, payload, runAt: options.runAt })) })
  }

  async onApplicationBootstrap() {
    if (!env.RUN_JOBS) return
    await this.startRecurring()
    this.loop = this.work()
  }

  /** Makes sure each recurring job has one waiting run; a lock keeps two starting workers from adding it twice. */
  private async startRecurring() {
    for (const type of this.recurring) {
      await this.prisma.$transaction(async (tx) => {
        await lock(tx, `recurring-job:${type}`)
        if (!(await tx.job.count({ where: { type, failedAt: null } }))) await tx.job.create({ data: { type, payload: {} } })
      })
    }
  }

  async beforeApplicationShutdown() {
    this.stopping = true
    await this.loop
    await Promise.allSettled(this.running)
  }

  private async work() {
    while (!this.stopping) {
      const free = PARALLEL - this.running.size
      if (free === 0) {
        await Promise.race(this.running)
        continue
      }
      const jobs = await this.claim(free).catch((error: Error) => {
        this.logger.error(`Could not claim jobs: ${error.message}`)
        return []
      })
      for (const job of jobs) {
        const done: Promise<void> = this.execute(job).finally(() => this.running.delete(done))
        this.running.add(done)
      }
      if (!jobs.length) await sleep(IDLE_MS)
    }
  }

  private claim(limit: number) {
    return this.prisma.$queryRaw<Job[]>`
      UPDATE "Job" SET "lockedUntil" = now() + ${Prisma.raw(LEASE)}, "attempts" = "attempts" + 1
      WHERE "id" IN (
        SELECT "id" FROM "Job"
        WHERE "failedAt" IS NULL AND "runAt" <= now() AND ("lockedUntil" IS NULL OR "lockedUntil" < now())
        ORDER BY "runAt" LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING *`
  }

  private async execute(job: Job) {
    const handler = this.handlers.get(job.type)
    try {
      if (!handler) throw new Error(`No handler for job type "${job.type}".`)
      await handler.run(job.payload)
      await this.prisma.job.delete({ where: { id: job.id } })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const giveUp = job.attempts >= (handler?.maxAttempts ?? 1)
      this.logger.error(`Job ${job.type} id=${job.id} attempt ${job.attempts} failed${giveUp ? ', giving up' : ''}: ${message}`)
      await this.prisma.job
        .update({
          where: { id: job.id },
          data: { lastError: message.slice(0, 2_000), lockedUntil: null, ...(giveUp ? { failedAt: new Date() } : { runAt: retryAt(job.attempts) }) },
        })
        .catch((saveError: Error) => this.logger.error(`Job id=${job.id}: could not save the failure: ${saveError.message}`))
    }
  }
}

/** 10 s, 20 s, 40 s … up to one hour. */
const retryAt = (attempts: number) => new Date(Date.now() + Math.min(10_000 * 2 ** (attempts - 1), 3_600_000))
