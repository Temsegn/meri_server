import type { INestApplication } from '@nestjs/common'
import type { AddressInfo } from 'node:net'
import type { createApp as CreateApp } from '../../src/app'

process.env.NODE_ENV = 'test'
// Nest's dependency injection needs decorator metadata, which tsx doesn't emit, so tests start the compiled app.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createApp } = require('../../dist/app') as { createApp: typeof CreateApp }

export type TestApi = {
  app: INestApplication
  call: (method: string, path: string, body?: unknown) => Promise<{ status: number; headers: Headers; data: any }>
}

/** Starts the API on a free port against the local database. Refuses any other database. */
export async function startApi(): Promise<TestApi> {
  const host = new URL(process.env.DATABASE_URL ?? 'postgresql://unset').hostname
  if (!['localhost', '127.0.0.1'].includes(host)) throw new Error(`Tests only run against a local database, not "${host}".`)
  const app = await createApp()
  await app.listen(0, '127.0.0.1')
  const { port } = app.getHttpServer().address() as AddressInfo
  const base = `http://127.0.0.1:${port}/api/v1`
  return {
    app,
    async call(method, path, body) {
      const res = await fetch(`${base}${path}`, {
        method,
        headers: body === undefined ? {} : { 'content-type': 'application/json' },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      })
      const text = await res.text()
      return { status: res.status, headers: res.headers, data: text ? JSON.parse(text) : null }
    },
  }
}
