import { Injectable } from '@nestjs/common'
import { env } from '../config/env'
import type { Role } from './access'

/** Enough for every signed-in device a busy instance sees within a few seconds; the oldest entry goes first. */
const MAX_ENTRIES = 100_000

/**
 * Remembers, for a few seconds, that a session was live and its user's role, so a burst of requests from one phone
 * costs one session check instead of one per request. Whoever ends a session or refuses an account calls `forget…`, so
 * on this instance the change applies at once; other instances notice within ACCESS_CACHE_SECONDS. Super-admin routes
 * never use it.
 */
@Injectable()
export class AccessCache {
  private readonly ttlMs = env.ACCESS_CACHE_SECONDS * 1_000
  private readonly entries = new Map<string, { userId: string; role: Role; until: number }>()

  get(sessionId: string, userId: string): Role | undefined {
    const entry = this.entries.get(sessionId)
    if (!entry) return undefined
    if (entry.userId !== userId || entry.until <= Date.now()) {
      this.entries.delete(sessionId)
      return undefined
    }
    return entry.role
  }

  set(sessionId: string, userId: string, role: Role) {
    if (this.ttlMs <= 0) return
    this.entries.delete(sessionId)
    if (this.entries.size >= MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value as string)
    this.entries.set(sessionId, { userId, role, until: Date.now() + this.ttlMs })
  }

  forgetSession(sessionId: string) {
    this.entries.delete(sessionId)
  }

  forgetUser(userId: string) {
    for (const [sessionId, entry] of this.entries) if (entry.userId === userId) this.entries.delete(sessionId)
  }
}
