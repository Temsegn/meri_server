import { Injectable } from '@nestjs/common'
import { hash, verify } from '@node-rs/argon2'
import { env } from '../config/env'
import { WorkLine } from '../queue/work-line'

/**
 * argon2id for PINs and passwords, with a server-side pepper: a stolen database alone can't be used to guess PINs.
 * Hashing is slow on purpose and uses the CPU, so at most three run at once and a rush waits in line.
 */
@Injectable()
export class HashingService {
  private readonly line = new WorkLine(3, 2_000)
  private readonly secret = Buffer.from(env.HASH_PEPPER)
  private unknownUserHash?: Promise<string>

  hash(value: string) {
    return this.line.run(() => hash(value, { secret: this.secret }))
  }

  /** With no stored hash, still spends the same time, so a response's speed doesn't reveal whether an account exists. */
  async verify(stored: string | null, value: string) {
    this.unknownUserHash ??= this.hash('no account has this value')
    const target = stored ?? (await this.unknownUserHash)
    const matches = await this.line.run(() => verify(target, value, { secret: this.secret }))
    return stored !== null && matches
  }
}
