import type { ChannelDetails } from './google'

const TIMEOUT_MS = 10_000
const MAX_PAGE = 5_000_000
const ID = /^UC[\w-]{22}$/
const HANDLE = /^@[\p{L}\p{N}._·-]{3,30}$/u

/** The path of a channel's page on YouTube, or its id when the link already says it. Only the path is taken from what an admin types, never the host. */
export function channelPath(link: string): { id: string } | { path: string } | null {
  if (ID.test(link)) return { id: link }
  if (HANDLE.test(link)) return { path: `/${encodeURIComponent(link)}` }
  const url = URL.canParse(link) ? new URL(link) : null
  if (!url || !/^https?:$/.test(url.protocol) || !/^(www\.|m\.)?youtube\.com$/.test(url.hostname)) return null
  const [first = '', second = ''] = url.pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part))
  if (first === 'channel') return ID.test(second) ? { id: second } : null
  if (HANDLE.test(first)) return { path: `/${encodeURIComponent(first)}` }
  return (first === 'c' || first === 'user') && /^[\p{L}\p{N}._-]{1,100}$/u.test(second) ? { path: `/${first}/${encodeURIComponent(second)}` } : null
}

/** The channel's id, @handle and picture as its public page names them. */
export function readChannelPage(html: string): ({ id: string } & ChannelDetails) | null {
  const id = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/)?.[1] ?? html.match(/"externalId":"(UC[\w-]{22})"/)?.[1]
  if (!id) return null
  const handle = html.match(/"vanityChannelUrl":"https?:\/\/www\.youtube\.com\/(@[^"\\/]+)"/)?.[1]
  const imageUrl = html.match(/<meta property="og:image" content="(https:\/\/yt3\.[\w.-]+\/[^"]+)"/)?.[1]
  return { id, handle: handle ? decodeURIComponent(handle) : null, imageUrl: imageUrl ?? null }
}

/** Finds a channel by its @handle, link or id. The handle and picture stay unknown when only the id was given. */
export async function lookUpChannel(link: string, request: typeof fetch = fetch): Promise<({ id: string } & ChannelDetails) | 'bad-link' | 'not-found' | 'unreachable'> {
  const where = channelPath(link)
  if (!where) return 'bad-link'
  if ('id' in where) return { id: where.id, handle: null, imageUrl: null }
  try {
    // The cookie answers YouTube's consent page, which visitors from Europe get instead of the channel.
    const res = await request(`https://www.youtube.com${where.path}`, { headers: { Cookie: 'SOCS=CAI', 'Accept-Language': 'en' }, signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (res.status === 404) return 'not-found'
    if (!res.ok) return 'unreachable'
    return readChannelPage((await res.text()).slice(0, MAX_PAGE)) ?? 'unreachable'
  } catch {
    return 'unreachable'
  }
}
