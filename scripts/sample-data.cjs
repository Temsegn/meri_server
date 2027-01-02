// Sample data for looking at the dashboard: node scripts/sample-data.cjs add | remove | count   (uses DATABASE_URL)
// Every row's id starts with 5eed0000, so `remove` takes out exactly these rows and nothing else. Nothing here reaches
// real users: channels are off, courses unpublished, messages go only to sample users, and no payment or withdrawal is open.
const { PrismaClient } = require('@prisma/client')
const db = new PrismaClient()
const TAG = '5eed0000', DAY = 864e5, now = Date.now(), ago = (d) => new Date(now - d * DAY)
let seed = 77, n = 0
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const pick = (a) => a[Math.floor(rnd() * a.length)]
const many = (k, f) => Array.from({ length: k }, (_, i) => f(i))
const id = () => `${TAG}-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}`
const TABLES = ['youtubeCheck', 'youtubeChannel', 'courseStep', 'course', 'feedback', 'broadcast', 'withdrawal', 'walletEntry', 'platformEntry', 'premiumPeriod', 'payment', 'user']
const RANGE = { gte: `${TAG}-0000-0000-0000-000000000000`, lte: `${TAG}-ffff-ffff-ffff-ffffffffffff` }
const mine = (t) => (t === 'youtubeChannel' ? { id: { startsWith: 'UCseed' } } : t === 'youtubeCheck' ? { channelId: { startsWith: 'UCseed' } } : { id: RANGE })
const F = 'Hana Dawit Selam Abel Meron Yonas Betty Samuel Ruth Kaleb Tigist Biruk Mahlet Nahom Eden Henok Liya Fitsum Saron Robel Hiwot Amanuel Bethel Eyob'.split(' ')
const L = 'Tesfaye Bekele Alemu Girma Haile Kebede Desta Mulugeta Wolde Assefa Tadesse'.split(' ')

function rows() {
  const users = many(100, (i) => ({ id: id(), name: `${F[(i * 5) % 24]} ${L[(i * 7) % 11]}`, email: `${F[(i * 5) % 24].toLowerCase()}${i + 1}@example.com`, createdAt: ago(1 + rnd() ** 1.5 * 400) }))
  const age = (u) => (now - u.createdAt) / DAY
  const plans = [['SIX_MONTHS', '6 months', 6, 42000], ['ONE_YEAR', '1 year', 12, 70000]]
  const payment = [], premiumPeriod = [], platformEntry = [], walletEntry = [], withdrawal = []
  const old = users.filter((u) => age(u) > 190)
  many(200, (i) => {
    // 30 have Premium now, 14 payments failed, the rest have run out.
    const live = i < 30, failed = i >= 30 && i < 44
    const u = live ? users[i * 3] : pick(failed ? users : old), p = live || failed ? pick(plans) : pick(plans.filter((q) => q[2] * 30.4 + 2 < age(u)))
    const len = p[2] * 30.4, d = live ? rnd() * Math.min(age(u), len - 5) : failed ? rnd() * age(u) : len + 1 + rnd() * (age(u) - len - 1)
    const x = { id: id(), userId: u.id, plan: p[0], months: p[2], amountSantim: p[3], status: failed ? 'failed' : 'paid', chapaRef: `SAMPLE-${1000 + i}`, createdAt: ago(d), settledAt: ago(d) }
    payment.push(x)
    if (failed) return
    const at = { userId: u.id, createdAt: x.createdAt }
    platformEntry.push({ id: id(), kind: 'premium_payment', amountSantim: p[3], source: `payment:${x.id}`, note: p[1], ...at }, { id: id(), kind: 'payment_fee', amountSantim: -Math.round(p[3] * 0.03), source: `fee:${x.id}`, note: x.chapaRef, ...at })
    premiumPeriod.push({ id: id(), userId: u.id, plan: p[0], startsAt: x.createdAt, endsAt: new Date(+x.createdAt + len * DAY), source: `payment:${x.id}`, createdAt: x.createdAt, endingNoticeAt: ago(0), endedNoticeAt: ago(0) })
  })
  const balance = new Map()
  many(300, (i) => {
    const u = pick(users), yt = i % 3 === 0, amountSantim = yt ? 500 : 5000, x = { kind: yt ? 'youtube_reward' : 'invite_reward', source: `sample-reward:${i}`, userId: u.id, createdAt: ago(rnd() * age(u)) }
    walletEntry.push({ id: id(), amountSantim, ...x }); platformEntry.push({ id: id(), amountSantim: -amountSantim, ...x })
    balance.set(u.id, (balance.get(u.id) ?? 0) + amountSantim)
  })
  for (const u of users) {
    const b = balance.get(u.id) ?? 0
    if (b < 10000) continue
    const status = withdrawal.length % 9 === 0 ? 'failed' : 'paid', at = ago(rnd() * Math.min(age(u), 60)), w = { id: id(), userId: u.id, amountSantim: 10000, bankCode: 0, bankName: pick(['telebirr', 'CBE', 'Abyssinia', 'Awash']), accountNumber: 'SAMPLE', accountName: u.name, status, createdAt: at, settledAt: at }
    withdrawal.push(w); walletEntry.push({ id: id(), userId: u.id, amountSantim: -10000, kind: 'withdrawal', source: `withdrawal:${w.id}`, createdAt: at })
    if (status === 'failed') walletEntry.push({ id: id(), userId: u.id, amountSantim: 10000, kind: 'withdrawal_refund', source: `withdrawal-refund:${w.id}`, createdAt: at })
  }
  const T = [['Plan your week on Sunday', 'Take five minutes today and set your plan.'], ['Water first', 'Start the day with one glass.'], ['መልካም ቀን', 'ዛሬ አንድ ልማድ ጀምር።'], ['Three tasks for today', 'Choose only what matters.'], ['Sleep on time', 'Set an evening alarm in Meri.']]
  const FB = [['problem', 'The food reminder came 20 minutes late yesterday.'], ['idea', 'Add a weekly report I can share.'], ['thanks', 'I saved money for the first time. Thank you.'], ['problem', 'The app is slow when I open Notes.'], ['idea', 'Please add Afaan Oromo.'], ['thanks', 'ሜሪ በጣም ጠቃሚ ነው። አመሰግናለሁ።']]
  const youtubeChannel = ['Daily Money', 'Simple Habits', 'Addis Kitchen', 'Smart Study', 'Quiet Work', 'Family Planning'].map((name, i) => ({ id: `UCseed${String(i).padStart(18, '0')}`, name, handle: `@sample-${i + 1}`, active: false, position: 1000 + i }))
  const course = ['Spend less, save more', 'A calm morning', 'Cook for the whole week', 'Prepare for exams', 'Plan your workday', 'Read every day'].map((title, i) => ({ id: id(), title, summary: 'Short steps you can finish this week.', category: pick(['Money', 'Habits', 'Food', 'Study', 'Work']), published: false, createdAt: ago(5 + i * 4) }))
  return {
    user: users, payment, premiumPeriod, platformEntry, walletEntry, withdrawal, youtubeChannel, course,
    courseStep: course.flatMap((c) => ['Start small', 'Choose a time', 'Do it for three days', 'Look back'].map((title, position) => ({ id: id(), courseId: c.id, title, body: 'Pick the easiest part and do it today.', position }))),
    youtubeCheck: youtubeChannel.flatMap((c, i) => users.slice(0, 70 - i * 11).map((u) => ({ userId: u.id, channelId: c.id, status: 'subscribed', checkedAt: ago(3), rewardSantim: 500, rewardedAt: ago(3) }))),
    feedback: many(60, (i) => { const [kind, text] = FB[i % 6], d = 0.2 + i * 0.8; return { id: id(), userId: pick(users).id, kind, text, createdAt: ago(d), ...(i > 20 ? { doneAt: ago(d * 0.9) } : {}) } }),
    broadcast: (admin) => many(40, (i) => { const [title, body] = T[i % 5], to = users.slice(0, 20 + Math.floor(rnd() * 80)).map((u) => u.id), d = 0.5 + i * 2.3; return { id: id(), senderId: admin, title, body, kind: pick(['app', 'phone', 'full']), userIds: to, recipients: to.length, createdAt: ago(d), finishedAt: ago(d) } }),
  }
}

async function main(what) {
  await db.$transaction(async (t) => {
    if (what === 'remove') for (const k of TABLES) console.log('removed', k, (await t[k].deleteMany({ where: mine(k) })).count)
    if (what === 'add') {
      if (await t.user.count({ where: { id: RANGE } })) throw new Error('already added: remove it first')
      const admin = await t.user.findFirstOrThrow({ where: { role: 'SUPER_ADMIN', deletedAt: null }, orderBy: { createdAt: 'asc' } })
      const all = rows(); all.broadcast = all.broadcast(admin.id)
      for (const k of [...TABLES].reverse()) await t[k].createMany({ data: all[k] })
    }
    for (const k of TABLES) console.log(k.padEnd(16), 'sample', await t[k].count({ where: mine(k) }), ' all', await t[k].count())
  }, { timeout: 90000, maxWait: 20000 })
}
if (!['add', 'remove', 'count'].includes(process.argv[2])) throw new Error('add, remove or count')
main(process.argv[2]).catch((e) => { console.error(String(e.message).replace(/postgres\S+/g, '…').slice(-700)); process.exitCode = 1 }).finally(() => db.$disconnect())
