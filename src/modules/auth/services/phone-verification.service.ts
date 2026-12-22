import { HttpStatus, Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { lock } from '../../../core/database/locks'
import { PrismaService } from '../../../core/database/prisma.service'
import { AppError } from '../../../core/http/app-error'
import { digest, randomDigits, sameDigest } from '../../../core/security/secrets'
import { TokenService } from '../../../core/security/token.service'
import { SmsService } from '../../../core/sms/sms.service'
import { CODE, PROOF_TTL_SECONDS, TOKEN_PURPOSE } from '../constants/auth.constants'
import { PhoneCodeRepository } from '../repositories/phone-code.repository'

/** A phone number proven by an SMS code. Each proof works once. */
export type PhoneProof = { phone: string; codeId: string }

const codeDigest = (phone: string, code: string) => digest('sms-code', `${phone}:${code}`)
const verifyAgain = () => new AppError(HttpStatus.UNAUTHORIZED, 'VERIFY_AGAIN', 'Please confirm your phone number again.')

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
      if (wait > 0) throw new AppError(HttpStatus.TOO_MANY_REQUESTS, 'TOO_SOON', `Wait ${wait} seconds before asking for another code.`)
      if (sent.length >= CODE.perHour) throw new AppError(HttpStatus.TOO_MANY_REQUESTS, 'TOO_MANY_CODES', 'Too many codes for this number. Try again in an hour.')
      return this.codes.create(tx, { phone, codeHash: codeDigest(phone, code), expiresAt: new Date(now + CODE.ttlSeconds * 1_000) })
    })
    try {
      await this.sms.send({ phone, text: `${code} is your Meri code. It expires in 5 minutes. Never share it with anyone.` })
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
    const row = await this.codes.latestUnverified(phone)
    if (!row || row.expiresAt < new Date()) {
      throw new AppError(HttpStatus.BAD_REQUEST, 'CODE_EXPIRED', 'This code has expired. Ask for a new one.', { code: 'Expired.' })
    }
    if (!(await this.codes.takeAttempt(row.id, CODE.maxAttempts))) {
      throw new AppError(HttpStatus.TOO_MANY_REQUESTS, 'TOO_MANY_ATTEMPTS', 'Too many wrong codes. Ask for a new one.', { code: 'Ask for a new code.' })
    }
    if (!sameDigest(row.codeHash, codeDigest(phone, code)) || !(await this.codes.markVerified(row.id))) {
      throw new AppError(HttpStatus.BAD_REQUEST, 'WRONG_CODE', 'That code is not right. Check the text message.', { code: 'Wrong code.' })
    }
    return { phone, codeId: row.id }
  }

  /** The proof as a token the app holds until it registers, signs in or resets the PIN. */
  async issueProof(proof: PhoneProof) {
    const token = await this.tokens.sign(TOKEN_PURPOSE.phoneProof, { phone: proof.phone, cid: proof.codeId }, PROOF_TTL_SECONDS)
    return { proof: token, expiresInSeconds: PROOF_TTL_SECONDS }
  }

  async readProof(token: string): Promise<PhoneProof> {
    const claims = await this.tokens.verify<{ phone?: unknown; cid?: unknown }>(TOKEN_PURPOSE.phoneProof, token)
    if (typeof claims?.phone !== 'string' || typeof claims.cid !== 'string') throw verifyAgain()
    return { phone: claims.phone, codeId: claims.cid }
  }

  /** Checked before slow or counted work (hashing, PIN tries), so a used proof costs nothing. */
  async assertUnused(proof: PhoneProof) {
    if (!(await this.codes.isUnused(proof.codeId, proof.phone))) throw verifyAgain()
  }

  async use(db: Db, proof: PhoneProof) {
    if (!(await this.codes.use(db, proof.codeId, proof.phone))) throw verifyAgain()
  }
}
