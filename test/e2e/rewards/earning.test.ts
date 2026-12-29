import assert from 'node:assert/strict'
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import { admobVerifier } from '../../../src/core/admob/admob'
import { AdmobService } from '../../../src/core/admob/admob.service'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { type GoogleAccount, type GoogleClient, GoogleRefused } from '../../../src/core/google/google'
import { GoogleService } from '../../../src/core/google/google.service'
import { adminHelpers } from '../../support/admin'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'

const CHANNEL = 'UCmeriMeriMeriMeriMeri12'
const DEFAULTS = { sixMonthsPriceSantim: 42_000, oneYearPriceSantim: 70_000, inviteRewardSantim: 5_000, youtubeRewardSantim: 500, youtubeChannelId: null, youtubeChannelName: null, adPoints: 10, adsPerDay: 10 }

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
let admins: ReturnType<typeof adminHelpers>
let adminToken: string

/** A fake Google: who signs in, whether they follow the channel, and what was asked. */
const google = {
  account: { id: 'g-1', email: 'abebe@gmail.com', emailVerified: true } as GoogleAccount,
  follows: true,
  refuse: false,
  exchanged: [] as { code: string; verifier: string }[],
  revoked: [] as string[],
}
const fakeClient: GoogleClient = {
  authUrl: ({ state, codeChallenge, loginHint }) => `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ state, code_challenge: codeChallenge, login_hint: loginHint ?? '' })}`,
  exchange: async (code, verifier) => {
    google.exchanged.push({ code, verifier })
    if (google.refuse) throw new GoogleRefused('Google refused the sign-in code (HTTP 400).')
    return `token-${code}`
  },
  account: async () => google.account,
  follows: async () => google.follows,
  revoke: async (token) => void google.revoked.push(token),
}

/** AdMob's signing key, faked: callbacks signed with it are genuine to the server. */
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const adKeys = (async () => new Response(JSON.stringify({ keys: [{ keyId: '1', pem: publicKey.export({ type: 'spki', format: 'pem' }) }] }))) as unknown as typeof fetch
const adCallback = (userId: string, transactionId = randomUUID()) => {
  const content = `ad_network=1&ad_unit=2&reward_amount=10&reward_item=points&timestamp=${Date.now()}&transaction_id=${transactionId}&user_id=${userId}`
  return `${content}&signature=${sign('sha256', Buffer.from(content), { key: privateKey, dsaEncoding: 'der' }).toString('base64url')}&key_id=1`
}

before(async () => {
  api = await startApi()
  prisma = provider(api, 'core/database/prisma.service', PrismaService)
  helpers = authHelpers(api, prisma)
  admins = adminHelpers(api, prisma, helpers)
  const admin = await admins.createAdmin()
  adminToken = (await admins.adminSignIn(admin.email)).accessToken
  Object.defineProperty(provider(api, 'core/google/google.service', GoogleService), 'client', { value: fakeClient })
  Object.defineProperty(provider(api, 'core/admob/admob.service', AdmobService), 'verifier', { value: admobVerifier(adKeys) })
})
beforeEach(() => Object.assign(google, { account: { id: `g-${randomUUID()}`, email: 'abebe@gmail.com', emailVerified: true }, follows: true, refuse: false, exchanged: [], revoked: [] }))
after(async () => {
  await settings(DEFAULTS)
  await api.app.close()
})

const settings = (body: object, token = adminToken) => admins.call('PATCH', '/admin/settings', body, token)
async function premiumUser() {
  const user = await helpers.register()
  await prisma.premiumPeriod.create({ data: { userId: user.user.id, startsAt: new Date(), endsAt: new Date(Date.now() + 30 * 86_400_000), source: `test:${user.user.id}` } })
  return user
}
const youtube = (token: string) => api.call('GET', '/rewards/youtube', undefined, token)
const start = (token: string, email = 'Abebe@Gmail.com') => api.call('POST', '/rewards/youtube/start', { email }, token)
const stateOf = (authUrl: string) => new URL(authUrl).searchParams.get('state') ?? ''
const callback = (query: Record<string, string>) => api.call('GET', `/rewards/youtube/callback?${new URLSearchParams(query)}`)
const wallet = async (token: string) => (await api.call('GET', '/wallet', undefined, token)).data
/** Start, then come back from Google with a code. */
async function check(token: string) {
  const started = await start(token)
  assert.equal(started.status, 201, JSON.stringify(started.data))
  return callback({ state: stateOf(started.data.authUrl), code: randomUUID() })
}

test('settings: super admins change prices and rewards; each change is audited and used at once', async () => {
  const before = await admins.call('GET', '/admin/settings', undefined, adminToken)
  assert.equal(before.status, 200)
  assert.equal(before.data.sixMonthsPriceSantim, 42_000)

  const changed = await settings({ sixMonthsPriceSantim: 45_000, adPoints: 12 })
  assert.equal(changed.status, 200, JSON.stringify(changed.data))
  assert.deepEqual([changed.data.sixMonthsPriceSantim, changed.data.adPoints, changed.data.oneYearPriceSantim], [45_000, 12, 70_000])
  const plans = (await api.call('GET', '/subscriptions/plans')).data.items
  assert.equal(plans.find((plan: { id: string }) => plan.id === 'SIX_MONTHS').priceEtb, 450)
  const audit = await prisma.auditLog.findFirst({ where: { action: 'settings.update' }, orderBy: { createdAt: 'desc' } })
  assert.deepEqual(audit?.detail, { sixMonthsPriceSantim: { from: 42_000, to: 45_000 }, adPoints: { from: 10, to: 12 } })

  assert.equal(errorCode(await settings({ youtubeChannelId: 'not-a-channel' })), 'VALIDATION')
  assert.equal(errorCode(await settings({ adPoints: 0 })), 'VALIDATION')
  assert.equal(errorCode(await settings({})), 'VALIDATION')
  assert.equal(errorCode(await settings({ priceEtb: 1 })), 'VALIDATION')
  const user = await helpers.register()
  assert.equal((await settings({ adPoints: 99 }, user.accessToken)).status, 403)
  assert.equal((await settings(DEFAULTS)).status, 200)
})

test('youtube: free users are asked to upgrade; without a channel the check is unavailable', async () => {
  await settings({ youtubeChannelId: null })
  const free = await helpers.register()
  assert.equal(errorCode(await start(free.accessToken)), 'PREMIUM_REQUIRED')
  const premium = await premiumUser()
  assert.equal(errorCode(await start(premium.accessToken)), 'YOUTUBE_UNAVAILABLE')
  assert.equal((await youtube(premium.accessToken)).data.available, false)
  assert.equal(errorCode(await start(premium.accessToken, 'not an email')), 'VALIDATION')
})

test('youtube: a subscribed account matching the email earns the reward once, audited; tokens are revoked', async () => {
  await settings({ youtubeChannelId: CHANNEL, youtubeChannelName: 'Meri' })
  const user = await premiumUser()
  const before = (await youtube(user.accessToken)).data
  assert.deepEqual([before.available, before.status, before.rewardSantim, before.channel.url], [true, 'not_connected', 500, `https://www.youtube.com/channel/${CHANNEL}`])

  const started = await start(user.accessToken)
  const authUrl = new URL(started.data.authUrl)
  assert.equal(authUrl.searchParams.get('login_hint'), 'abebe@gmail.com')
  assert.equal((await youtube(user.accessToken)).data.status, 'connecting')
  const state = stateOf(started.data.authUrl)
  const page = await callback({ state, code: 'code-1' })
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-type') ?? '', /text\/html/)
  assert.match(page.data, /You follow the channel/)
  assert.ok(!page.data.includes('token-code-1'))
  assert.deepEqual(google.revoked, ['token-code-1'])
  assert.equal(google.exchanged[0].verifier.length, 64, 'PKCE verifier sent with the code')

  const after = (await youtube(user.accessToken)).data
  assert.deepEqual([after.status, after.earnedSantim, Boolean(after.rewardedAt)], ['subscribed', 500, true])
  const { balanceSantim, verified, entries } = await wallet(user.accessToken)
  assert.equal(balanceSantim, 500)
  assert.equal(verified, true, 'a real YouTube reward checks out')
  assert.equal(entries[0].kind, 'youtube_reward')
  assert.equal(await prisma.auditLog.count({ where: { action: 'rewards.youtube', targetId: user.user.id } }), 1)

  assert.match((await callback({ state, code: 'code-2' })).data, /expired/, 'a state works once')
  assert.equal(errorCode(await start(user.accessToken)), 'YOUTUBE_ALREADY_REWARDED')
  assert.equal((await wallet(user.accessToken)).balanceSantim, 500)
})

test('youtube: not subscribed, another Google account, cancelled or refused: no reward', async () => {
  await settings({ youtubeChannelId: CHANNEL })
  const user = await premiumUser()

  google.follows = false
  assert.match((await check(user.accessToken)).data, /Not subscribed yet/)
  assert.equal((await youtube(user.accessToken)).data.status, 'not_subscribed')
  assert.equal(google.revoked.length, 1)

  google.follows = true
  google.account = { id: 'g-other', email: 'someone@gmail.com', emailVerified: true }
  await check(user.accessToken)
  assert.equal((await youtube(user.accessToken)).data.status, 'email_mismatch')

  google.account = { id: 'g-unverified', email: 'abebe@gmail.com', emailVerified: false }
  await check(user.accessToken)
  assert.equal((await youtube(user.accessToken)).data.status, 'email_mismatch')

  google.refuse = true
  await check(user.accessToken)
  assert.equal((await youtube(user.accessToken)).data.status, 'failed')

  const started = await start(user.accessToken)
  assert.match((await callback({ state: stateOf(started.data.authUrl), error: 'access_denied' })).data, /cancelled/)
  assert.equal((await youtube(user.accessToken)).data.status, 'failed')

  assert.match((await callback({ state: 'made-up', code: 'x' })).data, /expired/)
  const late = await start(user.accessToken)
  await prisma.youtubeCheck.updateMany({ where: { userId: user.user.id }, data: { stateExpiresAt: new Date(Date.now() - 1_000) } })
  assert.match((await callback({ state: stateOf(late.data.authUrl), code: 'x' })).data, /expired/)
  assert.equal((await wallet(user.accessToken)).balanceSantim, 0)
})

test('youtube: one Google account earns once, even across Meri accounts and repeated callbacks', async () => {
  await settings({ youtubeChannelId: CHANNEL })
  const first = await premiumUser()
  const second = await premiumUser()
  google.account = { id: `g-shared-${randomUUID()}`, email: 'abebe@gmail.com', emailVerified: true }
  await check(first.accessToken)
  assert.match((await check(second.accessToken)).data, /Already rewarded/)
  assert.equal((await youtube(second.accessToken)).data.status, 'account_used')
  assert.equal((await wallet(second.accessToken)).balanceSantim, 0)

  const third = await premiumUser()
  google.account = { id: `g-${randomUUID()}`, email: 'abebe@gmail.com', emailVerified: true }
  const state = stateOf((await start(third.accessToken)).data.authUrl)
  google.exchanged = []
  await Promise.all([callback({ state, code: 'a' }), callback({ state, code: 'b' }), callback({ state, code: 'c' })])
  assert.equal((await wallet(third.accessToken)).balanceSantim, 500)
  assert.equal(google.exchanged.length, 1, 'only one callback used the state')
})

test('ads: a signed AdMob reward adds points once, up to the daily limit, for Premium users only', async () => {
  await settings({ adPoints: 10, adsPerDay: 2 })
  const user = await premiumUser()
  const ssv = (query: string) => api.call('GET', `/rewards/ads/ssv?${query}`)
  const points = async () => (await api.call('GET', '/rewards/ads', undefined, user.accessToken)).data

  assert.deepEqual(await points(), { points: 0, watchedToday: 0, adsPerDay: 2, pointsPerAd: 10, entries: [] })
  const first = adCallback(user.user.id)
  assert.equal((await ssv(first)).status, 200)
  assert.equal((await ssv(first)).status, 200, 'AdMob retrying is fine')
  assert.equal((await points()).points, 10, 'the same ad counts once')
  await ssv(adCallback(user.user.id))
  await ssv(adCallback(user.user.id))
  const after = await points()
  assert.deepEqual([after.points, after.watchedToday, after.entries.length], [20, 2, 2], 'no more than the daily limit')

  assert.equal((await ssv(adCallback(user.user.id).replace('reward_amount=10', 'reward_amount=99'))).status, 403, 'tampered')
  assert.equal((await ssv('')).status, 200, 'AdMob testing the URL')
  const free = await helpers.register()
  assert.equal((await ssv(adCallback(free.user.id))).status, 200)
  assert.equal(await prisma.pointEntry.count({ where: { userId: free.user.id } }), 0, 'free users earn nothing')
  assert.equal(errorCode(await api.call('GET', '/rewards/ads')), 'UNAUTHENTICATED')
  await settings({ adsPerDay: 10 })
})
