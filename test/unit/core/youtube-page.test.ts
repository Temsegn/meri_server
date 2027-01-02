import assert from 'node:assert/strict'
import { test } from 'node:test'
import { channelPath, lookUpChannel, readChannelPage } from '../../../src/core/google/youtube-page'

const ID = 'UC_x5XG1OV2P6uZZ5FSM9Ttw'

test('a handle, a link or an id names a channel; other sites and pages do not', () => {
  assert.deepEqual(channelPath(ID), { id: ID })
  assert.deepEqual(channelPath(`https://www.youtube.com/channel/${ID}/videos`), { id: ID })
  for (const link of ['@meri-app', 'https://www.youtube.com/@meri-app', 'https://m.youtube.com/@meri-app/videos?x=1']) assert.deepEqual(channelPath(link), { path: '/%40meri-app' }, link)
  assert.deepEqual(channelPath('https://youtube.com/c/MeriApp'), { path: '/c/MeriApp' })
  for (const link of ['meri', 'https://evil.example/@meri-app', 'https://www.youtube.com.evil.example/@meri-app', 'https://www.youtube.com/watch?v=1', 'file:///@meri-app', 'https://www.youtube.com/channel/nope']) assert.equal(channelPath(link), null, link)
})

test('the page gives the id, handle and picture; a missing page and a failure are told apart', async () => {
  const html = `<link rel="canonical" href="https://www.youtube.com/channel/${ID}"><meta property="og:image" content="https://yt3.googleusercontent.com/a=s900">{"vanityChannelUrl":"http://www.youtube.com/@Meri"}`
  const channel = { id: ID, handle: '@Meri', imageUrl: 'https://yt3.googleusercontent.com/a=s900' }
  assert.deepEqual(readChannelPage(html), channel)
  const asked: string[] = []
  const answer = (status: number, body = '') => (async (url: string) => (asked.push(url), new Response(body, { status }))) as unknown as typeof fetch
  assert.deepEqual(await lookUpChannel('@meri', answer(200, html)), channel)
  assert.deepEqual(asked, ['https://www.youtube.com/%40meri'])
  assert.equal(await lookUpChannel('@meri', answer(404)), 'not-found')
  assert.equal(await lookUpChannel('@meri', answer(200, 'a consent page')), 'unreachable')
  assert.equal(await lookUpChannel('@meri', (async () => Promise.reject(new Error('down'))) as typeof fetch), 'unreachable')
})
