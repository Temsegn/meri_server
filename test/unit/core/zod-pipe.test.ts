import assert from 'node:assert/strict'
import { test } from 'node:test'
import { z } from 'zod'
import { AppError } from '../../../src/core/http/app-error'
import { ZodPipe } from '../../../src/core/http/zod.pipe'

const pipe = new ZodPipe(z.object({ name: z.string().trim().min(2, 'Too short.'), age: z.number().int('Whole years.').min(0) }))

test('returns the parsed value', () => {
  assert.deepEqual(pipe.transform({ name: '  Abebe ', age: 30 }), { name: 'Abebe', age: 30 })
})

test('reports the first problem of each field', () => {
  assert.throws(
    () => pipe.transform({ name: 'A', age: 1.5 }),
    (error: AppError) => {
      assert.equal(error.getStatus(), 400)
      assert.equal(error.code, 'VALIDATION')
      assert.deepEqual(error.fields, { name: 'Too short.', age: 'Whole years.' })
      return true
    },
  )
})

test('a missing body is a body problem', () => {
  assert.throws(() => pipe.transform(undefined), (error: AppError) => 'body' in (error.fields ?? {}))
})
