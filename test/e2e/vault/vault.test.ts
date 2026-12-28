import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, test } from 'node:test'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
})
after(() => api.app.close())

const push = (token: string, vault: unknown) => api.call('POST', '/vault/changes', { vault }, token)
const pull = (token: string, since = 0) => api.call('GET', `/vault/changes?since=${since}`, undefined, token)
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
/** What the phone sends: random bytes stand in for real ciphertext, which the server never opens anyway. */
const vault = (fields: Record<string, unknown> = {}) => ({
  deleted: false,
  updatedAt: minutesAgo(10),
  iterations: 600_000,
  salt: randomBytes(16).toString('base64'),
  iv: randomBytes(12).toString('base64'),
  data: randomBytes(300).toString('base64'),
  ...fields,
})

async function twoPhones() {
  const first = await helpers.register(undefined, '258036', 'Phone A')
  const second = await helpers.signIn(first.email, first.pin, 'Phone B')
  return { userId: first.user.id, a: first.accessToken, b: second.accessToken }
}

test('vault: the encrypted vault reaches the other phone exactly as sent', async () => {
  const { a, b } = await twoPhones()
  assert.deepEqual((await pull(b)).data, { vault: null, since: 0, more: false })
  const saved = vault()
  assert.equal((await push(a, saved)).status, 204)
  const page = (await pull(b)).data
  assert.deepEqual(page.vault, saved)
  assert.deepEqual((await pull(b, page.since)).data, { vault: null, since: page.since, more: false })
})

test('vault: the newest save wins as a whole; a removed vault is wiped and comes back when saved again', async () => {
  const { userId, a, b } = await twoPhones()
  const newer = vault({ updatedAt: minutesAgo(2) })
  await push(a, vault({ updatedAt: minutesAgo(10) }))
  await push(b, newer)
  await push(a, vault({ updatedAt: minutesAgo(5) }))
  assert.deepEqual((await pull(a)).data.vault, newer)

  const removedAt = minutesAgo(1)
  await push(b, { deleted: true, updatedAt: removedAt })
  assert.deepEqual((await pull(a)).data.vault, { deleted: true, updatedAt: removedAt })
  const row = await prisma.vault.findUniqueOrThrow({ where: { userId } })
  assert.deepEqual([row.salt, row.iv, row.data], [null, null, null], 'no ciphertext is kept after removal')

  const fresh = vault({ updatedAt: new Date().toISOString() })
  await push(a, fresh)
  assert.deepEqual((await pull(b)).data.vault, fresh)
})

test('vault: another user never sees or changes it', async () => {
  const owner = await twoPhones()
  const stranger = (await helpers.register()).accessToken
  const saved = vault()
  await push(owner.a, saved)
  await push(stranger, vault({ updatedAt: minutesAgo(1) }))
  assert.deepEqual((await pull(owner.a)).data.vault, saved)
  assert.notDeepEqual((await pull(stranger)).data.vault, saved)
})

test('vault: weak or malformed vaults are refused; signed in only', async () => {
  const { a } = await twoPhones()
  const bad = [
    vault({ iterations: 1000 }),
    vault({ iv: randomBytes(16).toString('base64') }),
    vault({ salt: 'not base64!' }),
    vault({ data: 'A'.repeat(96_004) }),
    vault({ kdf: 'MD5' }),
    { deleted: true },
    { deleted: true, updatedAt: minutesAgo(1), data: 'AAAA' },
  ]
  for (const body of bad) assert.equal(errorCode(await push(a, body)), 'VALIDATION', JSON.stringify(body).slice(0, 100))
  assert.equal(errorCode(await api.call('POST', '/vault/changes', {}, a)), 'VALIDATION')
  assert.equal(errorCode(await api.call('GET', '/vault/changes')), 'UNAUTHENTICATED')
})
