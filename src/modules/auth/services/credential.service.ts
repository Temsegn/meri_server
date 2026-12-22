import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { HashingService } from '../../../core/security/hashing.service'
import { PASSWORD_MAX_TRIES, PIN_MAX_TRIES } from '../constants/auth.constants'
import { AuthErrors } from '../constants/auth.errors'
import { CredentialRepository, type Secret } from '../repositories/credential.repository'

/** `locked`: no tries were left, so the secret wasn't compared. `triesLeft`: after this wrong one (0: now locked). */
export type SecretCheck = { ok: true } | { ok: false; locked: boolean; triesLeft: number }

type Kind = 'pin' | 'password'

/** PINs and passwords: hashing, checking and counting wrong tries. The same rules for both. */
@Injectable()
export class CredentialService {
  constructor(
    private readonly credentials: CredentialRepository,
    private readonly hashing: HashingService,
  ) {}

  /** Hash before a transaction opens: hashing is slow, and a transaction should never wait for it. */
  async hash(kind: Kind, value: string): Promise<Secret> {
    const hash = await this.hashing.hash(value)
    return kind === 'pin' ? { pinHash: hash } : { passwordHash: hash }
  }

  save(db: Db, userId: string, secret: Secret) {
    return this.credentials.set(db, userId, secret)
  }

  async isLocked(userId: string, maxTries: number) {
    return ((await this.credentials.find(userId))?.failedSignIns ?? 0) >= maxTries
  }

  /** Throws WRONG_PIN or PIN_LOCKED unless the PIN is right. The 5th wrong PIN locks it. */
  async assertPin(userId: string, pin: string, field: 'pin' | 'currentPin', signedIn: boolean) {
    const result = await this.check(userId, 'pin', pin, PIN_MAX_TRIES)
    if (result.ok) return
    throw result.locked || result.triesLeft === 0 ? AuthErrors.pinLocked() : AuthErrors.wrongPin(result.triesLeft, field, signedIn)
  }

  /** A signed-in admin's password. Throws WRONG_PASSWORD, or ACCOUNT_LOCKED once no tries are left. */
  async assertPassword(userId: string, password: string, field: 'password' | 'currentPassword') {
    const result = await this.check(userId, 'password', password, PASSWORD_MAX_TRIES)
    if (result.ok) return
    throw result.locked ? AuthErrors.accountLocked() : AuthErrors.wrongPassword(field)
  }

  /**
   * Counts the try before comparing, so parallel guesses get no extra tries; the right secret clears the count.
   * With no account (`userId` null) it still compares, so the answer takes the same time either way.
   */
  async check(userId: string | null, kind: Kind, value: string, maxTries: number): Promise<SecretCheck> {
    const stored = userId ? await this.credentials.find(userId) : null
    if (!userId || !stored) {
      await this.hashing.verify(null, value)
      return { ok: false, locked: false, triesLeft: 0 }
    }
    const tries = await this.credentials.takeTry(userId, maxTries)
    if (tries === null) return { ok: false, locked: true, triesLeft: 0 }
    if (!(await this.hashing.verify(kind === 'pin' ? stored.pinHash : stored.passwordHash, value))) {
      return { ok: false, locked: false, triesLeft: maxTries - tries }
    }
    await this.credentials.clearTries(userId)
    return { ok: true }
  }
}
