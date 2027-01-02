import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import type { GeminiAnswer, GeminiClient, GeminiRequest } from '../../../src/core/gemini/gemini'
import { GeminiService } from '../../../src/core/gemini/gemini.service'
import { adminHelpers } from '../../support/admin'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'

const DEFAULTS = { aiEnabled: true, aiFreeAsks: 5, aiPremiumPerDay: 10, aiPremiumPerMonth: null }
const ANSWER: GeminiAnswer = { text: '', calls: [{ name: 'reply', args: { text: 'Added.' } }], complete: true, inputTokens: 100, outputTokens: 20 }

// The running app is the compiled one, so its error classes must come from there too.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { GeminiNoAnswer, GeminiRefused } = require('../../../dist/core/gemini/gemini') as typeof import('../../../src/core/gemini/gemini')

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
let admins: ReturnType<typeof adminHelpers>
let adminToken: string

/** A fake Gemini: what it was asked, and what it answers. */
const gemini = { asked: [] as GeminiRequest[], answer: async (): Promise<GeminiAnswer> => ANSWER }
const fakeClient: GeminiClient = {
  generate: (request) => {
    gemini.asked.push(request)
    return gemini.answer()
  },
}
const setClient = (value: GeminiClient | undefined) => Object.defineProperty(provider(api, 'core/gemini/gemini.service', GeminiService), 'client', { value, configurable: true })

before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
  admins = adminHelpers(api, prisma, helpers)
  adminToken = (await admins.adminSignIn((await admins.createAdmin()).email)).accessToken
})
beforeEach(async () => {
  Object.assign(gemini, { asked: [], answer: async () => ANSWER })
  setClient(fakeClient)
  await settings(DEFAULTS)
})
after(async () => {
  await settings(DEFAULTS)
  await api.app.close()
})

async function settings(body: object) {
  const res = await admins.call('PATCH', '/admin/settings', body, adminToken)
  assert.equal(res.status, 200, JSON.stringify(res.data))
}
async function premiumUser() {
  const user = await helpers.register()
  await prisma.premiumPeriod.create({ data: { userId: user.user.id, startsAt: new Date(), endsAt: new Date(Date.now() + 30 * 86_400_000), source: `test:${user.user.id}` } })
  return user
}
const body = (text = 'Add gym at 6pm', extra: object = {}) => ({ messages: [{ role: 'user', text }], context: { firstName: 'Abebe' }, today: '2027-01-01', now: '10:30', language: 'en', ...extra })
const chat = (token: string, sent: object = body()) => api.call('POST', '/assistant/chat', sent, token)
const usage = async (token: string) => (await api.call('GET', '/assistant/usage', undefined, token)).data
const sentData = () => gemini.asked[0].contents[0].parts.map((part) => ('text' in part ? part.text : '')).join('')
const M4A = Buffer.concat([Buffer.from([0, 0, 0, 28]), Buffer.from('ftypM4A '), Buffer.alloc(2_000)])
async function transcribe(token: string, audio: Buffer = M4A, phrases = 'ውሃ\nGym') {
  const form = new FormData()
  form.append('audio', new Blob([new Uint8Array(audio)]), 'voice.m4a')
  form.append('phrases', phrases)
  const { port } = api.app.getHttpServer().address() as { port: number }
  const res = await fetch(`http://127.0.0.1:${port}/api/v1/assistant/transcribe`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form })
  return { status: res.status, data: (await res.json()) as any }
}

test('chat: brings the reply and known actions; unknown actions and arguments are dropped', async () => {
  const user = await helpers.register()
  gemini.answer = async () => ({
    ...ANSWER,
    calls: [...ANSWER.calls, { name: 'create_task', args: { title: 'Gym', date: '2027-01-01', time: '18:00', isAdmin: true } }, { name: 'send_money', args: { amount: 5 } }],
  })
  const res = await chat(user.accessToken)
  assert.equal(res.status, 200, JSON.stringify(res.data))
  assert.equal(res.data.reply, 'Added.')
  assert.deepEqual(res.data.actions, [{ name: 'create_task', args: { title: 'Gym', date: '2027-01-01', time: '18:00' } }])
  assert.deepEqual(res.data.usage, { premium: false, period: 'total', limit: 5, used: 1, remaining: 4 })
  const row = await prisma.aiUsage.findFirstOrThrow({ where: { userId: user.user.id } })
  assert.deepEqual([row.kind, row.inputTokens, row.outputTokens], ['ask', 100, 20])
})

test('chat: the vault and anything unknown in the app data never reach Google', async () => {
  const user = await helpers.register()
  await chat(user.accessToken, body('hi', { context: { firstName: 'Abebe', passwords: [{ site: 'x', password: 'hunter2' }], vault: 'hunter2' } }))
  assert.match(sentData(), /Abebe/)
  assert.ok(!JSON.stringify(gemini.asked).includes('hunter2'))
})

test('chat: Amharic gets an Amharic reply, with the days ahead and their Ethiopian dates', async () => {
  const user = await helpers.register()
  await chat(user.accessToken, body('ነገ ጠዋት 2 ሰዓት ስፖርት'))
  assert.match(sentData(), /write `reply` in Amharic/)
  assert.match(sentData(), /2027-01-01 Friday \(Ethiopian .*23\b.*\) today/)
  assert.match(sentData(), /2027-01-02 Saturday .* tomorrow/)
  assert.match(gemini.asked[0].system, /2→08:00/)
})

test('chat: the times already taken are shown on their day, and line breaks arrive as line breaks', async () => {
  const user = await helpers.register()
  gemini.answer = async () => ({ ...ANSWER, calls: [{ name: 'reply', args: { text: 'Your day:\\n- 08:00 Gym' } }] })
  const context = {
    tasksToday: [{ title: 'Done one', time: '09:00', done: true }, { title: 'Gym', time: '18:00' }, null],
    upcomingTasks: [{ title: 'Meeting', date: '2027-01-02', time: '10:00' }, { title: 'No time', date: '2027-01-02' }],
  }
  const res = await chat(user.accessToken, body('plan tomorrow', { context }))
  assert.equal(res.data.reply, 'Your day:\n- 08:00 Gym')
  assert.match(sentData(), /today — already taken: 18:00 Gym\n/)
  assert.match(sentData(), /tomorrow — already taken: 10:00 Meeting\n/)
})

test('chat: too much app data is trimmed, and a long Amharic conversation fits', async () => {
  const user = await helpers.register()
  const long = 'ሰላም '.repeat(1_000).trim()
  const messages = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'user' : 'assistant', text: long.slice(0, 4_000) }))
  const res = await chat(user.accessToken, { ...body(), messages, context: { firstName: 'Abebe', notes: 'n'.repeat(70_000), tasksToday: ['Gym'] } })
  assert.equal(res.status, 200, JSON.stringify(res.data))
  assert.ok(sentData().length < 62_000)
  assert.match(sentData(), /"tooMuchToSend":\["notes"\]/)
  assert.match(sentData(), /Gym/)
})

test('chat: a note the app writes about a card never comes back as words, and deletions go to the phone, which asks', async () => {
  const user = await helpers.register()
  const both = [{ name: 'delete_task', args: { taskId: 't1' } }, { name: 'delete_task', args: { taskId: 't2' } }]
  const text = 'I can delete these two:\n[Card: delete_task{"taskId":"t1","days":[1,2]}. The user has not answered yet.]'
  gemini.answer = async () => ({ ...ANSWER, calls: [{ name: 'reply', args: { text } }, ...both] })
  const res = await chat(user.accessToken, body('ሁሉንም ተግባራት ሰርዝ'))
  assert.equal(res.data.reply, 'I can delete these two:')
  assert.deepEqual(res.data.actions, both)
})

test('limits: free questions are counted in total, and the limit holds when many are sent at once', async () => {
  const user = await helpers.register()
  const results = await Promise.all(Array.from({ length: 8 }, () => chat(user.accessToken)))
  assert.equal(results.filter((res) => res.status === 200).length, 5)
  const refused = results.find((res) => res.status !== 200)!
  assert.deepEqual([refused.status, errorCode(refused)], [403, 'AI_LIMIT_REACHED'])
  assert.equal(gemini.asked.length, 5, 'a refused question never reaches Google')
  await prisma.aiUsage.updateMany({ where: { userId: user.user.id }, data: { createdAt: new Date(Date.now() - 40 * 86_400_000) } })
  assert.equal((await chat(user.accessToken)).status, 403, 'they don’t come back another day')
  assert.equal((await transcribe(user.accessToken)).status, 403, 'nothing is left to say it for')
})

test('limits: Premium has 10 a day, back the next day, and a monthly limit only when one is set', async () => {
  const user = await premiumUser()
  for (let i = 0; i < 10; i++) assert.equal((await chat(user.accessToken)).status, 200)
  const over = await chat(user.accessToken)
  assert.equal(errorCode(over), 'AI_LIMIT_REACHED')
  assert.match(over.data.error.message, /today/)
  await prisma.aiUsage.updateMany({ where: { userId: user.user.id }, data: { createdAt: new Date(Date.now() - 25 * 3_600_000) } })
  assert.deepEqual(await usage(user.accessToken), { enabled: true, premium: true, period: 'day', limit: 10, used: 0, remaining: 10 })
  await settings({ aiPremiumPerMonth: 0 })
  assert.match((await chat(user.accessToken)).data.error.message, /month/)
})

test('limits: a failed answer isn’t counted, and each failure has its own code', async () => {
  const user = await helpers.register()
  const failures: [() => Promise<GeminiAnswer>, number, string][] = [
    [() => Promise.reject(new Error('Gemini answered HTTP 429.')), 503, 'AI_BUSY'],
    [() => Promise.reject(new GeminiRefused('x')), 503, 'AI_UNAVAILABLE'],
    [() => Promise.reject(new GeminiNoAnswer('x')), 422, 'AI_NO_ANSWER'],
    [async () => ({ ...ANSWER, complete: false }), 422, 'AI_NO_ANSWER'],
  ]
  for (const [answer, status, code] of failures) {
    gemini.answer = answer
    const res = await chat(user.accessToken)
    assert.deepEqual([res.status, errorCode(res)], [status, code])
  }
  assert.equal((await usage(user.accessToken)).used, 0)
})

test('transcribe: brings the words, isn’t a question, and refuses what isn’t a recording', async () => {
  const user = await helpers.register()
  gemini.answer = async () => ({ ...ANSWER, calls: [], text: '{"text":" ነገ ስፖርት "}' })
  const res = await transcribe(user.accessToken)
  assert.deepEqual([res.status, res.data], [200, { text: 'ነገ ስፖርት' }])
  assert.match(gemini.asked[0].system, /ውሃ, Gym/)
  assert.deepEqual(gemini.asked[0].contents[0].parts[0], { inlineData: { mimeType: 'audio/m4a', data: M4A.toString('base64') } })
  assert.equal((await usage(user.accessToken)).used, 0)
  assert.equal((await transcribe(user.accessToken, Buffer.from('not audio at all'))).data.error.code, 'AUDIO_INVALID')
  assert.equal((await transcribe(user.accessToken, Buffer.concat([M4A, Buffer.alloc(1_000_000)]))).status, 413)
  await prisma.aiUsage.createMany({ data: Array.from({ length: 59 }, () => ({ userId: user.user.id, kind: 'transcription' as const })) })
  assert.equal((await transcribe(user.accessToken)).data.error.code, 'AI_LIMIT_REACHED')
})

test('notes: one question each; a cut-off result is refused so it can’t replace the note', async () => {
  const user = await helpers.register()
  const note = (sent: object) => api.call('POST', '/assistant/notes', { title: 'Plan', content: 'ገበያ መሄድ', language: 'am', ...sent }, user.accessToken)
  gemini.answer = async () => ({ ...ANSWER, calls: [], text: '- [ ] ገበያ መሄድ' })
  const res = await note({ action: 'checklist' })
  assert.equal(res.status, 200, JSON.stringify(res.data))
  assert.equal(res.data.text, '- [ ] ገበያ መሄድ')
  assert.equal(res.data.usage.remaining, 4)
  assert.equal((await note({ action: 'ask' })).status, 400, 'asking needs a question')
  gemini.answer = async () => ({ ...ANSWER, calls: [], text: 'half', complete: false })
  assert.equal(errorCode(await note({ action: 'improve' })), 'AI_TOO_LONG')
  assert.equal((await usage(user.accessToken)).used, 1)
})

test('off without a key or when a super admin turns it off, and signed-in users only', async () => {
  const user = await helpers.register()
  await settings({ aiEnabled: false })
  assert.deepEqual([errorCode(await chat(user.accessToken)), (await usage(user.accessToken)).enabled], ['AI_UNAVAILABLE', false])
  await settings({ aiEnabled: true })
  setClient(undefined)
  assert.deepEqual([errorCode(await chat(user.accessToken)), (await usage(user.accessToken)).enabled], ['AI_UNAVAILABLE', false])
  assert.equal((await chat('')).status, 401)
  assert.equal(gemini.asked.length, 0)
})

test('chat: bad input is refused before anything is counted', async () => {
  const user = await helpers.register()
  for (const sent of [body('hi', { today: '2027-13-01' }), body('hi', { now: '25:00' }), body('hi', { messages: [] }), body('hi', { messages: [{ role: 'assistant', text: 'x' }] })]) {
    assert.equal((await chat(user.accessToken, sent)).status, 400)
  }
  assert.equal((await usage(user.accessToken)).used, 0)
})

test('transcribe: words in a script nobody spoke are asked for once more, and never passed on', async () => {
  const user = await helpers.register()
  const hear = (...texts: string[]) => {
    gemini.asked = []
    gemini.answer = async () => ({ ...ANSWER, calls: [], text: JSON.stringify({ text: texts[gemini.asked.length - 1] }) })
  }
  hear('پیہەکانو 10 لیترو', 'በየቀኑ 10 ሊትር ውሃ')
  assert.equal((await transcribe(user.accessToken)).data.text, 'በየቀኑ 10 ሊትር ውሃ')
  hear('پیہ', 'پیہ')
  assert.equal((await transcribe(user.accessToken)).data.text, '')
  hear('ነገ gym at 6:30 — አስታውሰኝ!')
  assert.equal((await transcribe(user.accessToken)).data.text, 'ነገ gym at 6:30 — አስታውሰኝ!')
  assert.equal(gemini.asked.length, 1)
})
