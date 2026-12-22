import { Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import { JobQueue } from './job-queue.service'

/** Something that happened in one module that others may react to. Payloads are JSON: dates arrive as strings. */
export type AppEvent<T extends Prisma.InputJsonObject> = { readonly name: string; readonly payload?: T }

export const defineEvent = <T extends Prisma.InputJsonObject>(name: string): AppEvent<T> => ({ name })

/**
 * Events between modules, delivered through the job queue. Publishing writes one job per subscriber inside the
 * publisher's transaction: if the change is saved, every subscriber is sure to hear about it, each with its own retries.
 */
@Injectable()
export class EventBus {
  private readonly subscribers = new Map<string, string[]>()

  constructor(private readonly jobs: JobQueue) {}

  /** Call when a module starts. `subscriber` names the reaction, for example 'notifications.sign-in-alert'. */
  subscribe<T extends Prisma.InputJsonObject>(event: AppEvent<T>, subscriber: string, react: (payload: T) => Promise<void>) {
    const type = `${event.name} > ${subscriber}`
    this.jobs.handle(type, react)
    this.subscribers.set(event.name, [...(this.subscribers.get(event.name) ?? []), type])
  }

  async publish<T extends Prisma.InputJsonObject>(tx: Prisma.TransactionClient, event: AppEvent<T>, payload: T) {
    const types = this.subscribers.get(event.name) ?? []
    if (types.length) await tx.job.createMany({ data: types.map((type) => ({ type, payload })) })
  }
}
