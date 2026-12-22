import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sendWithAfroMessage } from '../../../src/core/sms/afromessage'

const sms = { phone: '+251911223344', text: '123456 is your Meri code.' }
const config = { token: 'secret-token-value', sender: 'Meri' }
const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch

test('afromessage: posts the text with the token in the header, and returns the message id', async () => {
  let sent: { url: string; init: RequestInit } | undefined
  const request = (async (url: string, init: RequestInit) => {
    sent = { url, init }
    return new Response(JSON.stringify({ acknowledge: 'success', response: { message_id: 'm-1' } }))
  }) as typeof fetch
  assert.deepEqual(await sendWithAfroMessage(sms, config, request), { messageId: 'm-1' })
  assert.equal(sent?.url, 'https://api.afromessage.com/api/send')
  assert.equal(sent?.init.method, 'POST')
  assert.equal((sent?.init.headers as Record<string, string>).Authorization, 'Bearer secret-token-value')
  assert.deepEqual(JSON.parse(String(sent?.init.body)), { to: sms.phone, message: sms.text, sender: 'Meri' })
})

test('afromessage: a refusal throws, even with HTTP 200, and never shows the token', async () => {
  for (const request of [
    answer(200, { acknowledge: 'error', response: { errors: ['Invalid sender'] } }),
    answer(401, { acknowledge: 'error', response: { message: 'Unauthorized' } }),
    (async () => new Response('<html>down</html>', { status: 502 })) as typeof fetch,
  ]) {
    await assert.rejects(sendWithAfroMessage(sms, config, request), (error: Error) => {
      assert.match(error.message, /^AfroMessage refused the text/)
      assert.doesNotMatch(error.message, /secret-token-value/)
      return true
    })
  }
})
