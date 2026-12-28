import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pooledUrl } from '../../../src/core/database/prisma.service'

test('pooledUrl adds the pool size and wait', () => {
  const url = new URL(pooledUrl('postgresql://u:p@db.example.com/meri?sslmode=require', 12, 7))
  assert.equal(url.searchParams.get('connection_limit'), '12')
  assert.equal(url.searchParams.get('pool_timeout'), '7')
  assert.equal(url.searchParams.get('sslmode'), 'require')
})

test('pooledUrl keeps values the URL already sets', () => {
  const url = new URL(pooledUrl('postgresql://u:p@db.example.com/meri?connection_limit=3', 12, 7))
  assert.equal(url.searchParams.get('connection_limit'), '3')
  assert.equal(url.searchParams.get('pool_timeout'), '7')
})
