import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import type { PrismaService } from '../../../src/core/database/prisma.service'
import { MetricsService } from '../../../src/core/metrics/metrics.service'
import { JobQueue, SHUTDOWN_GRACE_MS } from '../../../src/core/queue/job-queue.service'

/** A queue with one job that never finishes, as when a provider call hangs. */
function stuckQueue() {
  const queue = new JobQueue({} as PrismaService, new MetricsService())
  ;(queue as unknown as { running: Set<Promise<void>> }).running.add(new Promise(() => {}))
  return queue
}

test('shutdown waits for running jobs, but never past the grace period', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    let stopped = false
    const stopping = stuckQueue()
      .beforeApplicationShutdown()
      .then(() => (stopped = true))
    await Promise.resolve()
    mock.timers.tick(SHUTDOWN_GRACE_MS - 1)
    await new Promise(setImmediate)
    assert.equal(stopped, false, 'still waiting for the job')
    mock.timers.tick(1)
    await stopping
    assert.equal(stopped, true)
  } finally {
    mock.timers.reset()
  }
})

test('shutdown with nothing running ends at once', async () => {
  const queue = new JobQueue({} as PrismaService, new MetricsService())
  await queue.beforeApplicationShutdown()
})
