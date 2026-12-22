/**
 * 1,000 people sign up at the same moment (PEOPLE to change): send code → verify → register.
 * Run against a local API only:  API_URL=http://localhost:4100/api/v1 npm run test:load
 */
import { randomInt } from 'node:crypto'

const API = process.env.API_URL ?? 'http://localhost:4000/api/v1'
if (!['localhost', '127.0.0.1'].includes(new URL(API).hostname)) throw new Error('Load tests run against a local API only.')
const PEOPLE = Number(process.env.PEOPLE ?? 1_000)

async function post(path: string, body: unknown) {
  const res = await fetch(`${API}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: res.status, data: (await res.json()) as Record<string, string> }
}

async function rush<T extends { status: number }>(name: string, work: (() => Promise<T>)[]) {
  const started = performance.now()
  const results = await Promise.all(work.map((run) => run()))
  const statuses: Record<number, number> = {}
  for (const { status } of results) statuses[status] = (statuses[status] ?? 0) + 1
  console.log(`${name}: ${JSON.stringify(statuses)} in ${((performance.now() - started) / 1_000).toFixed(1)}s`)
  return results
}

async function main() {
  const block = String(randomInt(0, 10_000)).padStart(4, '0')
  const phones = Array.from({ length: PEOPLE }, (_, i) => `+2517${block}${String(i).padStart(4, '0')}`)
  const codes = await rush(`${PEOPLE} codes`, phones.map((phone) => () => post('/auth/phone/code', { phone })))
  const proofs = await rush(`${PEOPLE} checks`, phones.map((phone, i) => () => post('/auth/phone/verify', { phone, code: codes[i].data.devCode })))
  const people = await rush(`${PEOPLE} sign-ups`, proofs.map((p) => () => post('/auth/register', { proof: p.data.proof, name: 'Rush Tester', pin: '2580' })))
  const joined = people.filter((res) => res.status === 201).length
  if (joined !== PEOPLE) throw new Error(`Only ${joined} of ${PEOPLE} signed up.`)
  console.log(`OK: all ${PEOPLE} signed up.`)
}

void main()
