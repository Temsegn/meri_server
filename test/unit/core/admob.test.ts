import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { test } from 'node:test'
import { admobVerifier } from '../../../src/core/admob/admob'

/** A stand-in for Google's signing key, published the way AdMob publishes its own. */
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const keys = { keys: [{ keyId: 3335741209, pem: publicKey.export({ type: 'spki', format: 'pem' }), base64: '' }] }
const published = () => {
  let fetches = 0
  const request = (async () => {
    fetches++
    return new Response(JSON.stringify(keys), { status: 200 })
  }) as unknown as typeof fetch
  return { verifier: admobVerifier(request), fetches: () => fetches }
}
const USER = '0d3f8c3e-58b8-4bb4-9a3e-2b1f0a6c1d11'
const content = (transactionId = 'tx-1', userId = USER) =>
  `ad_network=5450213213286189855&ad_unit=1234567890&reward_amount=10&reward_item=points&timestamp=1767000000000&transaction_id=${transactionId}&user_id=${userId}`
const signed = (query: string, keyId = '3335741209') => `${query}&signature=${sign('sha256', Buffer.from(query), { key: privateKey, dsaEncoding: 'der' }).toString('base64url')}&key_id=${keyId}`

test('admob: a callback signed with the published key is a reward for its user', async () => {
  const { verifier } = published()
  assert.deepEqual(await verifier.reward(signed(content())), { transactionId: 'tx-1', userId: USER, adUnit: '1234567890', rewardAmount: 10, timestamp: 1767000000000 })
})

test('admob: a changed query, a wrong key or no signature is refused', async () => {
  const { verifier } = published()
  const genuine = signed(content())
  assert.equal(await verifier.reward(genuine.replace(USER, '11111111-1111-1111-1111-111111111111')), null, 'another user')
  assert.equal(await verifier.reward(genuine.replace('transaction_id=tx-1', 'transaction_id=tx-2')), null, 'another transaction')
  assert.equal(await verifier.reward(signed(content(), '42')), null, 'unknown key')
  assert.equal(await verifier.reward(content()), null, 'unsigned')
  assert.equal(await verifier.reward(`${content()}&signature=AAAA&key_id=3335741209`), null, 'bad signature')
})

test('admob: keys are fetched once and kept', async () => {
  const { verifier, fetches } = published()
  await verifier.reward(signed(content('a')))
  await verifier.reward(signed(content('b')))
  assert.equal(fetches(), 1)
})
