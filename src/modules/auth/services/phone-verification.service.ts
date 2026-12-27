import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { lock } from '../../../core/database/locks'
import { PrismaService } from '../../../core/database/prisma.service'
import { digest, randomDigits, sameDigest } from '../../../core/security/secrets'
import { TokenService } from '../../../core/security/token.service'
import { SmsService } from '../../../core/sms/sms.service'
import { CODE, PROOF_TTL_SECONDS, TOKEN_PURPOSE } from '../constants/auth.constants'
import { AuthErrors } from '../constants/auth.errors'
import { PhoneCodeRepository } from '../repositories/phone-code.repository'

/** A phone number proven by an SMS code. Each proof works once. */
export type PhoneProof = { phone: string; codeId: string }

const codeDigest = (phone: string, code: string) => digest('sms-code', `${phone}:${code}`)

/** SMS codes and the one-time proofs they give. Used by registration, sign-in, PIN reset and admin sign-in. */
@Injectable()
export class PhoneVerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly codes: PhoneCodeRepository,
    private readonly sms: SmsService,
    private readonly tokens: TokenService,
  ) {}

  /** The same answer whether or not the number has an account. */
  async sendCode(phone: string) {
    const code = randomDigits(CODE.length)
    const { id } = await this.prisma.$transaction(async (tx) => {
      // One request per number at a time, so the limits below can't be raced.
      await lock(tx, `phone-code:${phone}`)
      const now = Date.now()
      const sent = await this.codes.sentSince(tx, phone, new Date(now - 3_600_000))
      const wait = sent.length ? Math.ceil((sent[0].createdAt.getTime() + CODE.resendSeconds * 1_000 - now) / 1_000) : 0
      if (wait > 0) throw AuthErrors.tooSoon(wait)
      if (sent.length >= CODE.perHour) throw AuthErrors.tooManyCodes()
      return this.codes.create(tx, { phone, codeHash: codeDigest(phone, code), expiresAt: new Date(now + CODE.ttlSeconds * 1_000) })
    })
    try {
      await this.sms.send({ phone, text: `${code} is your Meri code. It expires in ${CODE.ttlSeconds / 60} minutes. Never share it with anyone.` })
    } catch (error) {
      // A code that was never sent must not count against the number's limits.
      await this.codes.delete(id)
      throw error
    }
    return {
      expiresInSeconds: CODE.ttlSeconds,
      resendAfterSeconds: CODE.resendSeconds,
      ...(this.sms.printsOnly ? { devCode: code } : {}),
    }
  }

  /** Checks the code and returns the proof. */
  async confirm(phone: string, code: string): Promise<PhoneProof> {
    // Any live code works: a resent text can arrive before the first one. At most CODE.perHour exist.
    const rows = await this.codes.liveUnverified(phone, new Date())
    if (!rows.length) throw AuthErrors.codeExpired()
    // Tries are counted on the newest code, before comparing, so parallel guesses can't get extra tries.
    if (!(await this.codes.takeAttempt(rows[0].id, CODE.maxAttempts))) throw AuthErrors.tooManyAttempts()
    const digest = codeDigest(phone, code)
    const match = rows.find((row) => sameDigest(row.codeHash, digest))
    if (!match || !(await this.codes.markVerified(match.id))) throw AuthErrors.wrongCode()
    return { phone, codeId: match.id }
  }

  /** The proof as a token the app holds until it registers, signs in or resets the PIN. */
  async issueProof(proof: PhoneProof) {
    const token = await this.tokens.sign(TOKEN_PURPOSE.phoneProof, { phone: proof.phone, cid: proof.codeId }, PROOF_TTL_SECONDS)
    return { proof: token, expiresInSeconds: PROOF_TTL_SECONDS }
  }

  async readProof(token: string): Promise<PhoneProof> {
    const claims = await this.tokens.verify<{ phone?: unknown; cid?: unknown }>(TOKEN_PURPOSE.phoneProof, token)
    if (typeof claims?.phone !== 'string' || typeof claims.cid !== 'string') throw AuthErrors.verifyAgain()
    return { phone: claims.phone, codeId: claims.cid }
  }

  /** Checked before slow or counted work (hashing, PIN tries), so a used proof costs nothing. */
  async assertUnused(proof: PhoneProof) {
    if (!(await this.codes.isUnused(proof.codeId, proof.phone))) throw AuthErrors.verifyAgain()
  }

  async use(db: Db, proof: PhoneProof) {
    if (!(await this.codes.use(db, proof.codeId, proof.phone))) throw AuthErrors.verifyAgain()
  }
}
