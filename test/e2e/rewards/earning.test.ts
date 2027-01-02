import assert from 'node:assert/strict'
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import { admobVerifier } from '../../../src/core/admob/admob'
import { AdmobService } from '../../../src/core/admob/admob.service'
import { PrismaService } from '../../../src/core/database/prisma.service'
import { type ChannelDetails, type GoogleAccount, type GoogleClient, GoogleRefused } from '../../../src/core/google/google'
import { GoogleService } from '../../../src/core/google/google.service'
import { InvitationsService } from '../../../src/modules/rewards/services/invitations.service'
import { adminHelpers } from '../../support/admin'
import { provider, startApi, type TestApi } from '../../support/app'
import { authHelpers, errorCode } from '../../support/auth'

const CHANNEL = 'UCmeriMeriMeriMeriMeri12'
const SECOND = 'UCmeriMeriMeriMeriMeri34'
const DEFAULTS = { inviteRewardSantim: 5_000, youtubeRewardSantim: 500, adPoints: 10, adsPerDay: 10, adsEnabled: true, youtubeEnabled: true, invitesEnabled: true, withdrawalsEnabled: true, aiEnabled: true, aiFreeAsks: 5, aiPremiumPerDay: 10, aiPremiumPerMonth: null }

let api: TestApi
let prisma: PrismaService
let helpers: ReturnType<typeof authHelpers>
let admins: ReturnType<typeof adminHelpers>
let adminToken: string

/** A fake Google: who signs in, whether they follow the channel, and what was asked. */
const google = {
  account: { id: 'g-1', email: 'abebe@gmail.com' } as GoogleAccount,
  follows: true,
  details: { handle: '@merigo', imageUrl: 'https://yt3.ggpht.com/m.jpg' } as ChannelDetails,
  described: 0,
  refuse: false,
  exchanged: [] as { code: string; verifier: string }[],
  revoked: [] as string[],
}
const fakeClient: GoogleClient = {
  authUrl: ({ state, codeChallenge }) => `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ state, code_challenge: codeChallenge })}`,
  exchange: async (code, verifier) => {
    google.exchanged.push({ code, verifier })
    if (google.refuse) throw new GoogleRefused('Google refused the sign-in code (HTTP 400).')
    return `token-${code}`
  },
  account: async () => google.account,
  follows: async () => google.follows,
  channel: async () => {
    google.described++
    return google.details
  },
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
  assert.equal((await saveChannel(CHANNEL, { name: 'Meri' })).status, 200)
  await saveChannel(SECOND, { name: 'Second', active: false })
  Object.defineProperty(provider(api, 'core/google/google.service', GoogleService), 'client', { value: fakeClient })
  Object.defineProperty(provider(api, 'core/admob/admob.service', AdmobService), 'verifier', { value: admobVerifier(adKeys) })
})
beforeEach(() => Object.assign(google, { account: { id: `g-${randomUUID()}`, email: 'abebe@gmail.com' }, follows: true, described: 0, refuse: false, exchanged: [], revoked: [] }))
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
const start = (token: string, channelId = CHANNEL) => api.call('POST', '/rewards/youtube/start', { channelId }, token)
/** One channel as the user sees it. */
const channel = async (token: string, id = CHANNEL) => (await youtube(token)).data.channels.find((one: { id: string }) => one.id === id)
const saveChannel = (id: string, body: object, token = adminToken) => admins.call('PUT', `/admin/youtube-channels/${id}`, body, token)
const stateOf = (authUrl: string) => new URL(authUrl).searchParams.get('state') ?? ''
const callback = (query: Record<string, string>) => api.call('GET', `/rewards/youtube/callback?${new URLSearchParams(query)}`)
const wallet = async (token: string) => (await api.call('GET', '/wallet', undefined, token)).data
/** Start, then come back from Google with a code. */
async function check(token: string, channelId = CHANNEL) {
  const started = await start(token, channelId)
  assert.equal(started.status, 201, JSON.stringify(started.data))
  return callback({ state: stateOf(started.data.authUrl), code: randomUUID() })
}

test('settings: super admins change rewards and limits; each change is audited and used at once', async () => {
  const before = await admins.call('GET', '/admin/settings', undefined, adminToken)
  assert.equal(before.status, 200)
  assert.equal(before.data.inviteRewardSantim, 5_000)

  const changed = await settings({ inviteRewardSantim: 6_000, adPoints: 12 })
  assert.equal(changed.status, 200, JSON.stringify(changed.data))
  assert.deepEqual([changed.data.inviteRewardSantim, changed.data.adPoints, changed.data.youtubeRewardSantim], [6_000, 12, 500])
  const audit = await prisma.auditLog.findFirst({ where: { action: 'settings.update' }, orderBy: { createdAt: 'desc' } })
  assert.deepEqual(audit?.detail, { inviteRewardSantim: { from: 5_000, to: 6_000 }, adPoints: { from: 10, to: 12 } })

  assert.equal(errorCode(await settings({ adPoints: 0 })), 'VALIDATION')
  assert.equal(errorCode(await settings({})), 'VALIDATION')
  assert.equal(errorCode(await settings({ priceEtb: 1 })), 'VALIDATION')
  const user = await helpers.register()
  assert.equal((await settings({ adPoints: 99 }, user.accessToken)).status, 403)
  assert.equal((await settings(DEFAULTS)).status, 200)
})

test('youtube: free users are asked to upgrade; only a channel on the list can be checked', async () => {
  const free = await helpers.register()
  assert.equal(errorCode(await start(free.accessToken)), 'PREMIUM_REQUIRED')
  const premium = await premiumUser()
  assert.equal(errorCode(await start(premium.accessToken, SECOND)), 'CHANNEL_NOT_FOUND', 'turned off')
  assert.equal(errorCode(await start(premium.accessToken, 'UCmeriMeriMeriMeriMeri99')), 'CHANNEL_NOT_FOUND')
  assert.equal(await channel(premium.accessToken, SECOND), undefined)
  assert.equal(errorCode(await start(premium.accessToken, 'not a channel')), 'VALIDATION')
})

test('youtube: a subscribed account, any the user likes, earns the reward once, audited; tokens are revoked', async () => {
  const user = await premiumUser()
  const before = (await youtube(user.accessToken)).data
  assert.deepEqual([before.available, before.rewardSantim, before.earnedSantim], [true, 500, 0])
  assert.deepEqual(before.channels, [{ id: CHANNEL, name: 'Meri', handle: null, imageUrl: null, url: `https://www.youtube.com/channel/${CHANNEL}`, status: 'not_connected', email: null, rewardedAt: null, earnedSantim: 0 }])

  const started = await start(user.accessToken)
  assert.equal((await channel(user.accessToken)).status, 'connecting')
  const state = stateOf(started.data.authUrl)
  const page = await callback({ state, code: 'code-1' })
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-type') ?? '', /text\/html/)
  assert.match(page.data, /You follow the channel/)
  assert.ok(!page.data.includes('token-code-1'))
  assert.deepEqual(google.revoked, ['token-code-1'])
  assert.equal(google.exchanged[0].verifier.length, 64, 'PKCE verifier sent with the code')

  const after = await channel(user.accessToken)
  assert.deepEqual([after.status, after.earnedSantim, Boolean(after.rewardedAt), after.email], ['subscribed', 500, true, 'abebe@gmail.com'])
  assert.deepEqual([after.handle, after.imageUrl], ['@merigo', 'https://yt3.ggpht.com/m.jpg'], 'the channel’s own name and picture, from YouTube')
  const { balanceSantim, verified, entries } = await wallet(user.accessToken)
  assert.equal(balanceSantim, 500)
  assert.equal(verified, true, 'a real YouTube reward checks out')
  assert.equal(entries[0].kind, 'youtube_reward')
  assert.equal(await prisma.auditLog.count({ where: { action: 'rewards.youtube', targetId: user.user.id } }), 1)

  assert.match((await callback({ state, code: 'code-2' })).data, /expired/, 'a state works once')
  assert.equal(errorCode(await start(user.accessToken)), 'YOUTUBE_ALREADY_REWARDED')
  assert.equal((await wallet(user.accessToken)).balanceSantim, 500)
})

test('youtube: not subscribed, cancelled or refused: no reward', async () => {
  const user = await premiumUser()

  google.follows = false
  assert.match((await check(user.accessToken)).data, /Not subscribed yet/)
  assert.equal((await channel(user.accessToken)).status, 'not_subscribed')
  assert.equal(google.revoked.length, 1)

  // A check an older server ended over the email can simply be made again.
  await prisma.youtubeCheck.updateMany({ where: { userId: user.user.id }, data: { status: 'email_mismatch' } })
  assert.equal((await channel(user.accessToken)).status, 'not_connected')

  google.follows = true
  google.refuse = true
  await check(user.accessToken)
  assert.equal((await channel(user.accessToken)).status, 'failed')

  const started = await start(user.accessToken)
  assert.match((await callback({ state: stateOf(started.data.authUrl), error: 'access_denied' })).data, /cancelled/)
  assert.equal((await channel(user.accessToken)).status, 'failed')

  assert.match((await callback({ state: 'made-up', code: 'x' })).data, /expired/)
  const late = await start(user.accessToken)
  await prisma.youtubeCheck.updateMany({ where: { userId: user.user.id }, data: { stateExpiresAt: new Date(Date.now() - 1_000) } })
  assert.match((await callback({ state: stateOf(late.data.authUrl), code: 'x' })).data, /expired/)
  assert.equal((await wallet(user.accessToken)).balanceSantim, 0)
})

test('youtube: one Google account earns once, even across Meri accounts and repeated callbacks', async () => {
  const first = await premiumUser()
  const second = await premiumUser()
  google.account = { id: `g-shared-${randomUUID()}`, email: 'abebe@gmail.com' }
  await check(first.accessToken)
  assert.match((await check(second.accessToken)).data, /Already rewarded/)
  assert.equal((await channel(second.accessToken)).status, 'account_used')
  assert.equal((await wallet(second.accessToken)).balanceSantim, 0)

  const third = await premiumUser()
  google.account = { id: `g-${randomUUID()}`, email: 'abebe@gmail.com' }
  const state = stateOf((await start(third.accessToken)).data.authUrl)
  google.exchanged = []
  await Promise.all([callback({ state, code: 'a' }), callback({ state, code: 'b' }), callback({ state, code: 'c' })])
  assert.equal((await wallet(third.accessToken)).balanceSantim, 500)
  assert.equal(google.exchanged.length, 1, 'only one callback used the state')
})

test('youtube: several channels each pay once, and super admins see who was verified', async () => {
  assert.equal((await saveChannel(SECOND, { name: 'Second', position: 1 })).status, 200)
  const user = await premiumUser()
  await check(user.accessToken)
  await check(user.accessToken, SECOND)
  assert.equal(google.described, 1, 'only the channel YouTube hasn’t described yet')
  const mine = (await youtube(user.accessToken)).data
  assert.deepEqual(mine.channels.map((one: { name: string; status: string }) => [one.name, one.status]), [['Meri', 'subscribed'], ['Second', 'subscribed']])
  assert.equal(mine.earnedSantim, 1_000)
  const { balanceSantim, verified } = await wallet(user.accessToken)
  assert.deepEqual([balanceSantim, verified], [1_000, true])

  const listed = (await admins.call('GET', '/admin/youtube-channels', undefined, adminToken)).data.items.find((one: { id: string }) => one.id === SECOND)
  assert.ok(listed.verified >= 1)
  const people = (await admins.call('GET', `/admin/youtube-channels/${SECOND}/subscribers`, undefined, adminToken)).data.items
  const { rewardedAt, ...person } = people.find((one: { userId: string }) => one.userId === user.user.id)
  assert.deepEqual(person, { userId: user.user.id, email: 'abebe@gmail.com', rewardSantim: 500 })
  assert.ok(rewardedAt)

  assert.equal((await saveChannel(SECOND, { name: 'Second', active: false })).data.active, false)
  assert.equal((await youtube(user.accessToken)).data.earnedSantim, 1_000, 'turning a channel off takes nothing back')
  assert.equal(await prisma.auditLog.count({ where: { action: 'rewards.youtube-channel', detail: { path: ['channelId'], equals: SECOND } } }) >= 3, true)
  const put = (ids: string[]) => admins.call('PUT', '/admin/youtube-channels/order', { ids }, adminToken)
  const order = async () => (await admins.call('GET', '/admin/youtube-channels', undefined, adminToken)).data.items.map((one: { id: string }) => one.id)
  const ids = await order()
  assert.equal((await put([...ids].reverse())).status, 204)
  assert.deepEqual(await order(), [...ids].reverse())
  await put(ids)
  const addChannel = (body: object) => admins.call('POST', '/admin/youtube-channels', body, adminToken)
  assert.equal(errorCode(await addChannel({ name: 'Again', link: SECOND })), 'CHANNEL_EXISTS')
  assert.equal(errorCode(await addChannel({ name: 'Bad', link: 'https://example.com/@meri' })), 'VALIDATION')
  const added = await addChannel({ name: 'Third', link: `https://www.youtube.com/channel/UC${randomUUID().replace(/-/g, '').slice(0, 22)}` })
  assert.equal(added.status, 201, JSON.stringify(added.data))
  assert.equal((await order()).at(-1), added.data.id, 'a new channel comes last')
  await saveChannel(added.data.id, { name: 'Third', active: false, position: 900 })

  assert.equal(errorCode(await saveChannel('not-a-channel', { name: 'x' })), 'VALIDATION')
  assert.equal((await saveChannel(SECOND, { name: 'x' }, user.accessToken)).status, 403)
  assert.equal((await admins.call('GET', '/admin/youtube-channels', undefined, user.accessToken)).status, 403)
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

test('switches: what a super admin turns off is refused and reported as off; earned money and promised rewards stay', async () => {
  await settings(DEFAULTS)
  const ways = async (token: string) => (await api.call('GET', '/rewards/ways', undefined, token)).data
  const invite = (token: string) => api.call('GET', '/rewards/invite', undefined, token)
  const claim = (token: string, code: string) => api.call('POST', '/rewards/invitation', { code }, token)
  const user = await premiumUser()
  const free = await helpers.register()
  assert.deepEqual(await ways(free.accessToken), { ads: true, youtube: true, invites: true, withdrawals: true }, 'all on at first')
  assert.equal(errorCode(await api.call('GET', '/rewards/ways')), 'UNAUTHENTICATED')

  await check(user.accessToken)
  await api.call('GET', `/rewards/ads/ssv?${adCallback(user.user.id)}`)
  const { code } = (await invite(user.accessToken)).data
  const friend = await helpers.register()
  assert.equal((await claim(friend.accessToken, code)).status, 204)
  const other = await premiumUser()
  const halfway = stateOf((await start(other.accessToken)).data.authUrl)

  assert.equal(errorCode(await settings({ adsEnabled: 'no' })), 'VALIDATION')
  const off = await settings({ adsEnabled: false, youtubeEnabled: false, invitesEnabled: false, withdrawalsEnabled: false })
  assert.equal(off.status, 200, JSON.stringify(off.data))
  assert.deepEqual(await ways(user.accessToken), { ads: false, youtube: false, invites: false, withdrawals: false })
  const audit = await prisma.auditLog.findFirst({ where: { action: 'settings.update' }, orderBy: { createdAt: 'desc' } })
  assert.deepEqual((audit?.detail as Record<string, unknown>).adsEnabled, { from: true, to: false })

  const adOff = adCallback(user.user.id)
  assert.equal((await api.call('GET', `/rewards/ads/ssv?${adOff}`)).status, 200, 'AdMob is answered, so it doesn’t retry')
  assert.equal((await api.call('GET', '/rewards/ads', undefined, user.accessToken)).data.points, 10, 'nothing added, nothing lost')

  assert.equal((await youtube(other.accessToken)).data.available, false)
  assert.equal(errorCode(await start(other.accessToken)), 'YOUTUBE_UNAVAILABLE')
  google.exchanged = []
  assert.match((await callback({ state: halfway, code: 'late' })).data, /Not available right now/)
  assert.equal(google.exchanged.length, 0, 'Google isn’t asked')
  assert.equal((await wallet(other.accessToken)).balanceSantim, 0)

  assert.equal(errorCode(await invite(user.accessToken)), 'INVITES_UNAVAILABLE')
  assert.equal(errorCode(await claim(free.accessToken, code)), 'INVITES_UNAVAILABLE')
  await provider(api, 'modules/rewards/services/invitations.service', InvitationsService).rewardInviter(friend.user.id)
  const kept = await wallet(user.accessToken)
  assert.deepEqual([kept.balanceSantim, kept.entries.length], [5_500, 2], 'the YouTube money stays; the friend already invited still pays')

  assert.equal(errorCode(await api.call('GET', '/wallet/banks', undefined, user.accessToken)), 'WITHDRAWALS_UNAVAILABLE')

  await settings(DEFAULTS)
  assert.equal((await invite(user.accessToken)).data.code, code, 'back on with the same code')
  assert.equal((await claim(free.accessToken, code)).status, 204)
  google.account = { id: `g-${randomUUID()}`, email: 'abebe@gmail.com' }
  assert.equal((await check(other.accessToken)).status, 200)
  assert.equal((await wallet(other.accessToken)).balanceSantim, 500)
  await settings(DEFAULTS)
})
