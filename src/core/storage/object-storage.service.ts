import { HttpStatus, Injectable } from '@nestjs/common'
import { env } from '../config/env'
import { AppError } from '../http/app-error'
import { type Bucket, objectTarget, presign } from './sigv4'

/** How long a phone may take to start an upload or a download with a link the server gave it. */
const LINK_SECONDS = { upload: 15 * 60, download: 5 * 60, server: 60 } as const
const TIMEOUT_MS = 10_000

/**
 * Files in one S3-compatible bucket (Cloudflare R2 in production). Phones upload and download directly with
 * short-lived signed links; the server only signs, checks and deletes. Off when the S3_* settings are missing.
 */
@Injectable()
export class ObjectStorage {
  private readonly bucket: Bucket | undefined =
    env.S3_ENDPOINT && env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
      ? { endpoint: new URL(env.S3_ENDPOINT), region: env.S3_REGION, bucket: env.S3_BUCKET, accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY }
      : undefined

  /** A link to PUT exactly this file; the phone must send the same content-type. */
  uploadLink(key: string, contentType: string) {
    const url = this.sign('PUT', key, LINK_SECONDS.upload, { 'content-type': contentType })
    return { url, method: 'PUT' as const, headers: { 'content-type': contentType }, expiresInSeconds: LINK_SECONDS.upload }
  }

  /** A link to GET the file, saved under its own name. */
  downloadLink(key: string, filename: string) {
    const disposition = `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`
    return { url: this.sign('GET', key, LINK_SECONDS.download, {}, { 'response-content-disposition': disposition }), expiresInSeconds: LINK_SECONDS.download }
  }

  /** The stored object's size in bytes, or null if it isn't there. */
  async size(key: string): Promise<number | null> {
    const res = await fetch(this.sign('HEAD', key, LINK_SECONDS.server), { method: 'HEAD', signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`Storage answered ${res.status} to HEAD.`)
    return Number(res.headers.get('content-length'))
  }

  /** Deleting something already gone is fine; any other failure throws, so the job retries. */
  async delete(key: string) {
    const res = await fetch(this.sign('DELETE', key, LINK_SECONDS.server), { method: 'DELETE', signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!res.ok && res.status !== 404) throw new Error(`Storage answered ${res.status} to DELETE.`)
  }

  private sign(method: 'GET' | 'PUT' | 'HEAD' | 'DELETE', key: string, expiresInSeconds: number, headers: Record<string, string> = {}, query?: Record<string, string>) {
    if (!this.bucket) throw new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'STORAGE_UNAVAILABLE', 'File storage isn’t set up on this server yet.')
    return presign(method, objectTarget(this.bucket, key), this.bucket, { expiresInSeconds, headers, query })
  }
}
