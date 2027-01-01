import type { INestApplication } from '@nestjs/common'
import type { AddressInfo } from 'node:net'
import type { createApp as CreateApp } from '../../src/app'

import 'dotenv/config'

process.env.NODE_ENV = 'test'
// Tests use their own database (TEST_DATABASE_URL), migrated before each run by test/support/prepare-db.ts.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
// Emails are printed, so invite tests get the link from the answer instead of a mail server.
process.env.SMTP_URL = ''
process.env.METRICS_TOKEN = 'test-metrics-token-0123456789abcdef'
// Never call Chapa from tests: payment tests replace the Chapa client, and no background job reaches it.
process.env.CHAPA_SECRET_KEY = ''
process.env.CHAPA_WEBHOOK_SECRET = 'test-webhook-secret'
// Never call Gemini from tests: assistant tests replace the client.
process.env.GEMINI_API_KEY = ''
// Files go to the local s3mock from docker-compose (it accepts any keys), never to real storage.
process.env.S3_ENDPOINT = 'http://127.0.0.1:9090'
process.env.S3_BUCKET = 'meriboost-receipts'
process.env.S3_ACCESS_KEY_ID = 'test'
process.env.S3_SECRET_ACCESS_KEY = 'test'
// Nest's dependency injection needs decorator metadata, which tsx doesn't emit, so tests start the compiled app.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createApp } = require('../../dist/app') as { createApp: typeof CreateApp }

export type TestApi = {
  app: INestApplication
  /** `token`: an access token, sent as `Authorization: Bearer`. `ip`: the caller's address, as the proxy would report it. */
  call: (method: string, path: string, body?: unknown, token?: string, ip?: string, headers?: Record<string, string>) => Promise<{ status: number; headers: Headers; data: any }>
}

/** Starts the API on a free port against the local database. Refuses any other database. */
export async function startApi(): Promise<TestApi> {
  const host = new URL(process.env.DATABASE_URL ?? 'postgresql://unset').hostname // TEST_DATABASE_URL, see above
  if (!['localhost', '127.0.0.1'].includes(host)) throw new Error(`Tests only run against a local database, not "${host}".`)
  const app = await createApp()
  await app.listen(0, '127.0.0.1')
  const { port } = app.getHttpServer().address() as AddressInfo
  const base = `http://127.0.0.1:${port}/api/v1`
  return {
    app,
    async call(method, path, body, token, ip, headers) {
      const res = await fetch(`${base}${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(ip ? { 'x-forwarded-for': ip } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      })
      const text = await res.text()
      const json = res.headers.get('content-type')?.includes('json')
      return { status: res.status, headers: res.headers, data: text ? (json ? JSON.parse(text) : text) : null }
    },
  }
}

/**
 * A provider from the running (compiled) app. `type` is the class from src, used for its name and its type;
 * `file` is its path under src/ without the extension.
 */
export function provider<T>(api: TestApi, file: string, type: abstract new (...args: never[]) => T): T {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return api.app.get((require(`../../dist/${file}`) as Record<string, unknown>)[type.name] as never)
}
