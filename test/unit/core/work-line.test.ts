import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { WorkLine } from '../../../src/core/queue/work-line'

test('runs at most `parallel` at once, the rest wait their turn', async () => {
  const line = new WorkLine(2, 10)
  let now = 0
  let most = 0
  const work = () => line.run(async () => (most = Math.max(most, ++now), await sleep(10), now--))
  await Promise.all(Array.from({ length: 8 }, work))
  assert.equal(most, 2)
  assert.equal(now, 0)
})

test('refuses new work with 503 BUSY when the line is full, and recovers', async () => {
  const line = new WorkLine(1, 2)
  const slow = () => line.run(() => sleep(20))
  const accepted = [slow(), slow(), slow()]
  await assert.rejects(slow(), (error: { code: string; getStatus: () => number }) => error.code === 'BUSY' && error.getStatus() === 503)
  await Promise.all(accepted)
  await line.run(async () => undefined)
})

test('a failing task frees its place', async () => {
  const line = new WorkLine(1, 1)
  await assert.rejects(line.run(() => Promise.reject(new Error('boom'))), /boom/)
  assert.equal(await line.run(async () => 'next'), 'next')
})
