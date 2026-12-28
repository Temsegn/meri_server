import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ArgumentsHost } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { ErrorFilter } from '../../../src/core/http/error.filter'

function send(exception: unknown) {
  const sent: { status?: number; body?: { error: { code: string } }; headers: Record<string, string> } = { headers: {} }
  const res = {
    setHeader: (name: string, value: string) => (sent.headers[name] = value),
    status: (status: number) => ((sent.status = status), res),
    json: (body: typeof sent.body) => (sent.body = body),
  }
  const host = { switchToHttp: () => ({ getRequest: () => ({ id: 'r1' }), getResponse: () => res }) }
  new ErrorFilter().catch(exception, host as unknown as ArgumentsHost)
  return sent
}

test('database overload or outage becomes 503 BUSY with Retry-After', () => {
  for (const code of ['P2024', 'P2028', 'P1001', 'P1002', 'P1008', 'P1017']) {
    const sent = send(new Prisma.PrismaClientKnownRequestError('Timed out', { code, clientVersion: 'test' }))
    assert.equal(sent.status, 503)
    assert.equal(sent.body?.error.code, 'BUSY')
    assert.equal(sent.headers['Retry-After'], '5')
  }
})

test('other database errors stay private 500s', () => {
  const sent = send(new Prisma.PrismaClientKnownRequestError('Unique constraint', { code: 'P2002', clientVersion: 'test' }))
  assert.equal(sent.status, 500)
  assert.deepEqual(sent.body, { error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.', requestId: 'r1' } })
})
