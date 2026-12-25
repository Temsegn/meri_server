import { createHash, createHmac } from 'node:crypto'

/** Signed-URL settings for one S3-compatible bucket (Cloudflare R2 in production). */
export type Bucket = { endpoint: URL; region: string; bucket: string; accessKeyId: string; secretAccessKey: string }

const hmac = (key: Buffer | string, text: string) => createHmac('sha256', key).update(text).digest()
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
/** RFC 3986, as SigV4 wants: everything but unreserved characters is %-encoded. */
const encode = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
const stamp = (at: Date) => at.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')

/**
 * An AWS Signature V4 pre-signed URL ("query-string authentication"). Whoever holds it may make this one request
 * until it expires; the secret key never leaves the server. Signed headers (such as content-type) must be sent
 * exactly as signed.
 */
export function presign(
  method: 'GET' | 'PUT' | 'HEAD' | 'DELETE',
  target: { host: string; path: string; protocol: string; region: string },
  keys: { accessKeyId: string; secretAccessKey: string },
  options: { expiresInSeconds: number; at?: Date; headers?: Record<string, string>; query?: Record<string, string> },
) {
  const at = options.at ?? new Date()
  const amzDate = stamp(at)
  const day = amzDate.slice(0, 8)
  const scope = `${day}/${target.region}/s3/aws4_request`
  const headers = { host: target.host, ...Object.fromEntries(Object.entries(options.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v.trim()])) }
  const signedHeaders = Object.keys(headers).sort().join(';')
  const query: Record<string, string> = {
    ...options.query,
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${keys.accessKeyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(options.expiresInSeconds),
    'X-Amz-SignedHeaders': signedHeaders,
  }
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((key) => `${encode(key)}=${encode(query[key])}`)
    .join('&')
  const canonicalHeaders = Object.keys(headers)
    .sort()
    .map((key) => `${key}:${headers[key as keyof typeof headers]}\n`)
    .join('')
  const canonicalRequest = [method, target.path, canonicalQuery, canonicalHeaders, signedHeaders, 'UNSIGNED-PAYLOAD'].join('\n')
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonicalRequest)].join('\n')
  const signingKey = ['s3', 'aws4_request'].reduce((key, part) => hmac(key, part), hmac(hmac(`AWS4${keys.secretAccessKey}`, day), target.region))
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex')
  return `${target.protocol}//${target.host}${target.path}?${canonicalQuery}&X-Amz-Signature=${signature}`
}

/** The path-style address of an object (`/bucket/key`), which R2 and S3-compatible servers all accept. */
export function objectTarget(bucket: Bucket, key: string) {
  const base = bucket.endpoint.pathname.replace(/\/$/, '')
  return {
    host: bucket.endpoint.host,
    protocol: bucket.endpoint.protocol,
    region: bucket.region,
    path: `${base}/${encode(bucket.bucket)}/${key.split('/').map(encode).join('/')}`,
  }
}
