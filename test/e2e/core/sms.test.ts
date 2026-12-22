import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { SmsService } from '../../../src/core/sms/sms.service'
import { provider, startApi, type TestApi } from '../../support/app'
import { waitFor } from '../../support/wait'

let api: TestApi
let prisma: PrismaService
let sms: SmsService
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  sms = provider(api, 'core/sms/sms.service', SmsService)
})
after(() => api.app.close())

const today = () => new Date(new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10))
const sentToday = async () => (await prisma.smsDay.findUnique({ where: { day: today() } }))?.sent ?? 0
const queued = () => prisma.job.count({ where: { type: 'sms.send', failedAt: null } })

test('a text is queued in the caller’s transaction, sent, and counted for the day', async () => {
  const before = await sentToday()
  await prisma.$transaction((tx) => sms.send(tx, { phone: '+251911223344', text: 'hello' }))
  assert.equal(await sentToday(), before + 1)
  await waitFor(async () => (await queued()) === 0)
})

test('past the daily cap texts are refused with 503 SMS_UNAVAILABLE', async () => {
  const before = await sentToday()
  await prisma.smsDay.upsert({ where: { day: today() }, create: { day: today(), sent: 20_000 }, update: { sent: 20_000 } })
  try {
    await assert.rejects(
      prisma.$transaction((tx) => sms.send(tx, { phone: '+251911223344', text: 'over' })),
      (error: { code: string; getStatus: () => number }) => error.code === 'SMS_UNAVAILABLE' && error.getStatus() === 503,
    )
    assert.equal(await queued(), 0)
  } finally {
    await prisma.smsDay.update({ where: { day: today() }, data: { sent: before } })
  }
})
