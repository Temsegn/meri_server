/**
 * Mixed traffic, as phones make it: mostly sync pulls, some pushes, profile and notifications reads.
 * Signs up USERS people first (emailed codes printed only: SMTP_URL empty), then keeps CONCURRENCY requests in flight for SECONDS, spread over
 * every URL in API_URLS (round-robin, like a load balancer). Prints requests/s, P50/P95/P99 and every non-2xx status.
 *
 *   API_URLS=http://localhost:4101/api/v1,http://localhost:4102/api/v1 USERS=200 CONCURRENCY=200 SECONDS=60 \
 *     npx tsx test/load/mixed.ts
 *
 * Local APIs only: it creates accounts and data.
 */
import { randomInt, randomUUID } from 'node:crypto'
import { Agent, request } from 'node:http'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'

type Target = { host: string; port: number; base: string }
type Plan = { targets: Target[]; tokens: string[]; concurrency: number; seconds: number }
type Report = { latencies: number[]; statuses: Record<string, number>; errors: number }

const urls = (process.env.API_URLS ?? 'http://localhost:4000/api/v1').split(',')
const targets: Target[] = urls.map((url) => {
  const u = new URL(url)
  if (!['localhost', '127.0.0.1'].includes(u.hostname)) throw new Error('Load tests run against a local API only.')
  return { host: u.hostname, port: Number(u.port || 80), base: u.pathname.replace(/\/$/, '') }
})

const agent = new Agent({ keepAlive: true, maxSockets: 1_000 })

/** Each simulated person gets their own address, as phones behind a load balancer do (the API trusts one proxy hop). */
const ipOf = (n: number) => `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`

function call(target: Target, method: string, path: string, body?: unknown, token?: string, ip = '10.0.0.1') {
  const payload = body === undefined ? undefined : JSON.stringify(body)
  return new Promise<{ status: number; text: string }>((resolve, reject) => {
    const req = request(
      {
        agent,
        host: target.host,
        port: target.port,
        method,
        path: `${target.base}${path}`,
        headers: {
          ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          'x-forwarded-for': ip,
        },
        timeout: 30_000,
      },
      (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => (text += chunk))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text }))
      },
    )
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', reject)
    if (payload) req.write(payload)
    req.end()
  })
}

const today = () => new Date().toISOString().slice(0, 10)
const task = () => ({ id: randomUUID(), deleted: false, updatedAt: new Date().toISOString(), title: 'Load test task', date: today(), priority: 'medium', reminder: false, important: false, done: false })

/** One request of the mix; the weights add up to 100. */
const mix: [number, (t: Target, token: string, ip: string) => Promise<{ status: number }>][] = [
  [30, (t, token, ip) => call(t, 'GET', '/habits/changes?since=0', undefined, token, ip)],
  [15, (t, token, ip) => call(t, 'GET', '/tasks/changes?since=0', undefined, token, ip)],
  [15, (t, token, ip) => call(t, 'POST', '/tasks/changes', { tasks: [task()], reviews: [] }, token, ip)],
  [10, (t, token, ip) => call(t, 'GET', '/notes/changes?since=0', undefined, token, ip)],
  [15, (t, token, ip) => call(t, 'GET', '/me', undefined, token, ip)],
  [10, (t, token, ip) => call(t, 'GET', '/notifications', undefined, token, ip)],
  [5, (t, _token, ip) => call(t, 'GET', '/health', undefined, undefined, ip)],
]
const pick = () => {
  let roll = randomInt(0, 100)
  for (const [weight, run] of mix) if ((roll -= weight) < 0) return run
  return mix[0][1]
}

async function drive({ targets, tokens, concurrency, seconds }: Plan): Promise<Report> {
  const until = Date.now() + seconds * 1_000
  const report: Report = { latencies: [], statuses: {}, errors: 0 }
  let next = 0
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (Date.now() < until) {
        const target = targets[next++ % targets.length]
        const started = performance.now()
        try {
          const who = randomInt(0, tokens.length)
          const { status } = await pick()(target, tokens[who], ipOf(who))
          report.latencies.push(performance.now() - started)
          report.statuses[status] = (report.statuses[status] ?? 0) + 1
        } catch {
          report.errors++
        }
      }
    }),
  )
  return report
}

async function signUp(count: number) {
  const block = String(randomInt(0, 10_000)).padStart(4, '0')
  const tokens: string[] = []
  for (let start = 0; start < count; start += 50) {
    const batch = Array.from({ length: Math.min(50, count - start) }, (_, i) => `load-${block}-${start + i}@load.meri`)
    const made = await Promise.all(
      batch.map(async (email, i) => {
        const t = targets[i % targets.length]
        const ip = ipOf(start + i)
        const code = JSON.parse((await call(t, 'POST', '/auth/email/code', { email }, undefined, ip)).text) as { devCode?: string }
        if (!code.devCode) throw new Error('No devCode: the API must run with SMTP_URL empty (codes printed, never real emails).')
        const proof = JSON.parse((await call(t, 'POST', '/auth/email/verify', { email, code: code.devCode }, undefined, ip)).text) as { proof: string }
        const user = await call(t, 'POST', '/auth/register', { proof: proof.proof, name: 'Load Tester', pin: '258036' }, undefined, ip)
        if (user.status !== 201) throw new Error(`Sign-up failed: ${user.status} ${user.text}`)
        return (JSON.parse(user.text) as { accessToken: string }).accessToken
      }),
    )
    tokens.push(...made)
  }
  return tokens
}

const percentile = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0

async function main() {
  const users = Number(process.env.USERS ?? 200)
  const concurrency = Number(process.env.CONCURRENCY ?? 200)
  const seconds = Number(process.env.SECONDS ?? 60)
  const threads = Number(process.env.THREADS ?? 4)

  console.log(`Signing up ${users} people…`)
  const tokens = await signUp(users)
  console.log(`Running ${concurrency} in flight for ${seconds}s on ${targets.length} instance(s), ${threads} client threads…`)
  const reports = await Promise.all(
    Array.from(
      { length: threads },
      () =>
        new Promise<Report>((resolve, reject) => {
          const worker = new Worker(__filename, {
            workerData: { targets, tokens, concurrency: Math.ceil(concurrency / threads), seconds } satisfies Plan,
            execArgv: ['--import', 'tsx'],
          })
          worker.once('message', resolve)
          worker.once('error', reject)
        }),
    ),
  )
  const latencies = reports.flatMap((r) => r.latencies).sort((a, b) => a - b)
  const statuses: Record<string, number> = {}
  for (const r of reports) for (const [s, n] of Object.entries(r.statuses)) statuses[s] = (statuses[s] ?? 0) + n
  const errors = reports.reduce((n, r) => n + r.errors, 0)
  const unexpected = Object.entries(statuses).filter(([s]) => !s.startsWith('2'))
  console.log(
    JSON.stringify(
      {
        requests: latencies.length,
        requestsPerSecond: Math.round(latencies.length / seconds),
        p50ms: Math.round(percentile(latencies, 50)),
        p95ms: Math.round(percentile(latencies, 95)),
        p99ms: Math.round(percentile(latencies, 99)),
        maxMs: Math.round(latencies.at(-1) ?? 0),
        statuses,
        networkErrors: errors,
      },
      null,
      2,
    ),
  )
  if (unexpected.length || errors) process.exitCode = 1
}

if (isMainThread) void main()
else void drive(workerData as Plan).then((report) => parentPort!.postMessage(report))
