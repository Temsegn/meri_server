import assert from 'node:assert/strict'
import { test } from 'node:test'
import { memoryJson } from '../../src/modules/assistant/orchestration/assistant.service'

test('memoryJson renders facts compactly and says when there are none', () => {
  assert.equal(memoryJson(undefined), '[] (nothing yet)')
  assert.equal(memoryJson([]), '[] (nothing yet)')
  const out = JSON.parse(memoryJson([{ id: 'm1', text: 'Works as a nurse', category: 'work', source: 'user' }, { bad: true }]))
  assert.deepEqual(out, [{ id: 'm1', category: 'work', fact: 'Works as a nurse' }])
})

test('memoryJson keeps the newest facts when over the cap', () => {
  const many = Array.from({ length: 200 }, (_, i) => ({ id: `m${i}`, text: `Fact number ${i} about the user`, category: 'other' }))
  const out = JSON.parse(memoryJson(many, 2_000)) as { id: string }[]
  assert.ok(JSON.stringify(out).length <= 2_000)
  assert.equal(out.at(-1)?.id, 'm199')
})
