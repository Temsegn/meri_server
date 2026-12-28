/**
 * Database outage drill: starts one API (dist/main.js) behind a TCP proxy to Postgres, cuts the proxy, checks the
 * API answers quickly (503s, readiness down, liveness up, no crash), restores it and checks the API recovers alone.
 *
 *   npx nest build
 *   DATABASE_URL=postgresql://…@localhost:5433/meri_load?schema=public npx tsx test/load/db-outage.ts
 *
 * Local databases only; the API prints emails instead of sending them and runs no background jobs.
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createConnection, createServer, type Server, type Socket } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'

const PROXY_PORT = 5499
const API_PORT = 4103
const base = `http://localhost:${API_PORT}/api/v1`

const target = new URL(process.env.DATABASE_URL ?? '')
if (!['localhost', '127.0.0.1'].includes(target.hostname)) throw new Error('Run the outage drill against a local database only.')
const proxied = new URL(target)
proxied.hostname = '127.0.0.1'
proxied.port = String(PROXY_PORT)

let proxy: Server | undefined
const open = new Set<Socket>()
function connect() {
  proxy = createServer((client) => {
    const db = createConnection(Number(target.port || 5432), target.hostname)
    for (const socket of [client, db]) {
      open.add(socket)
      socket.on('close', () => open.delete(socket))
      socket.on('error', () => socket.destroy())
    }
    client.pipe(db).pipe(client)
  }).listen(PROXY_PORT)
}
function cut() {
  proxy?.close()
  for (const socket of open) socket.destroy()
}

async function get(path: string, init?: RequestInit) {
  const started = performance.now()
  const res = await fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(30_000) })
  const body = (await res.text()).slice(0, 160)
  return { status: res.status, body, ms: Math.round(performance.now() - started) }
}
const emailCode = () =>
  get('/auth/email/code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `outage-${Date.now()}@load.meri` }) })

async function until(check: () => Promise<boolean>, seconds: number) {
  const end = Date.now() + seconds * 1_000
  while (Date.now() < end) {
    if (await check().catch(() => false)) return
    await sleep(250)
  }
  throw new Error(`Not reached within ${seconds}s`)
}

async function main() {
  connect()
  const api = spawn('node', ['dist/main.js'], {
    env: { ...process.env, DATABASE_URL: proxied.toString(), PORT: String(API_PORT), RUN_JOBS: 'false', SMTP_URL: '', NODE_ENV: 'development', DB_POOL_TIMEOUT_SECONDS: '3', LOG_FORMAT: 'json' },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  let exited: number | null = null
  api.on('exit', (code) => (exited = code ?? -1))
  try {
    await until(async () => (await get('/health/ready')).status === 200, 30)
    console.log('up:', (await emailCode()).status)

    cut()
    console.log('database cut')
    const ready = await get('/health/ready')
    const live = await get('/health/live')
    const write = await emailCode()
    console.log({ ready, live, write })
    assert.equal(ready.status, 503, 'readiness reports the outage')
    assert.equal(live.status, 200, 'the process itself is alive, so it is not restarted for nothing')
    assert.equal(write.status, 503, 'requests needing the database fail fast with 503')
    assert.ok(write.ms < 10_000, `answered in ${write.ms} ms, not left hanging`)
    assert.equal(exited, null, 'the API did not crash')

    connect()
    console.log('database back')
    const back = Date.now()
    await until(async () => (await get('/health/ready')).status === 200 && (await emailCode()).status === 200, 30)
    console.log(`recovered alone in ${Date.now() - back} ms`)
    assert.equal(exited, null)
    console.log('PASS')
  } finally {
    api.kill('SIGTERM')
    cut()
  }
}

main().catch((error) => {
  console.error('FAIL', error)
  process.exitCode = 1
})
