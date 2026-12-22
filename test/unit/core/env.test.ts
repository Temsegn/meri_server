import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'

const load = (vars: Record<string, string>) =>
  spawnSync(process.execPath, ['--import', 'tsx', '-e', "console.log(JSON.stringify(require('./src/core/config/env').env))"], {
    env: { PATH: process.env.PATH, DOTENV_CONFIG_PATH: '/nonexistent', ...vars },
    encoding: 'utf8',
  })

test('a bad environment stops the start with a readable list', () => {
  const result = load({ PORT: 'abc' })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /DATABASE_URL: Required/)
  assert.match(result.stderr, /PORT: Expected number/)
  assert.match(result.stderr, /APP_SECRET: Required/)
  assert.match(result.stderr, /HASH_PEPPER: Required/)
})

test('CORS origins are split and trimmed', () => {
  const result = load({ DATABASE_URL: 'postgresql://u:p@localhost:5432/db', APP_SECRET: 'a'.repeat(32), HASH_PEPPER: 'b'.repeat(32), CORS_ORIGINS: 'https://a.example, https://b.example,' })
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout).CORS_ORIGINS, ['https://a.example', 'https://b.example'])
})

test('AfroMessage needs its token', () => {
  const base = { DATABASE_URL: 'postgresql://u:p@localhost:5432/db', APP_SECRET: 'a'.repeat(32), HASH_PEPPER: 'b'.repeat(32), SMS_PROVIDER: 'afromessage' }
  const missing = load(base)
  assert.notEqual(missing.status, 0)
  assert.match(missing.stderr, /AFROMESSAGE_TOKEN: Set AFROMESSAGE_TOKEN/)
  assert.equal(load({ ...base, AFROMESSAGE_TOKEN: 'token' }).status, 0)
})
