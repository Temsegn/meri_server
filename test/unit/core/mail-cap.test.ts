import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PrismaService } from '../../../src/core/database/prisma.service'
import { MailService } from '../../../src/core/mail/mail.service'
import type { JobQueue } from '../../../src/core/queue/job-queue.service'

const mail = { to: 'someone@example.com', subject: 'Hi', text: 'Hello' }

/** A mail service whose daily counter answers `counted` (rows changed); `server` says whether a mail server is set. */
function service(counted: number, server = true) {
  const queued: unknown[] = []
  let calls = 0
  const prisma = { $executeRaw: async () => (calls++, counted) } as unknown as PrismaService
  const jobs = { add: async (_: string, data: unknown) => void queued.push(data) } as unknown as JobQueue
  const mailer = new MailService(prisma, jobs)
  ;(mailer as unknown as { transport: object | null }).transport = server ? {} : null
  return { mailer, queued, counterCalls: () => calls }
}

test('an email under the daily cap is queued', async () => {
  const { mailer, queued } = service(1)
  await mailer.send(mail)
  assert.deepEqual(queued, [mail])
})

test('once the daily cap is reached, emails are refused and nothing is queued', async () => {
  const { mailer, queued } = service(0)
  await assert.rejects(mailer.send(mail), (error: { code?: string; getStatus?: () => number }) => {
    assert.equal(error.code, 'MAIL_UNAVAILABLE')
    assert.equal(error.getStatus?.(), 503)
    return true
  })
  assert.deepEqual(queued, [])
})

test('printed emails (no mail server) are not counted', async () => {
  const { mailer, queued, counterCalls } = service(1, false)
  await mailer.send(mail)
  assert.equal(counterCalls(), 0)
  assert.deepEqual(queued, [mail])
})
