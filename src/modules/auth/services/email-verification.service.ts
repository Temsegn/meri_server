import { Injectable } from '@nestjs/common'
import type { Db } from '../../../core/database/db'
import { lock } from '../../../core/database/locks'
import { PrismaService } from '../../../core/database/prisma.service'
import { MailService } from '../../../core/mail/mail.service'
import { digest, randomDigits, sameDigest } from '../../../core/security/secrets'
import { TokenService } from '../../../core/security/token.service'
import { CODE, PROOF_TTL_SECONDS, TOKEN_PURPOSE } from '../constants/auth.constants'
import { AuthErrors } from '../constants/auth.errors'
import { EmailCodeRepository } from '../repositories/email-code.repository'

/** An email address proven by an emailed code. Each proof works once. */
export type EmailProof = { email: string; codeId: string }

const codeDigest = (email: string, code: string) => digest('email-code', `${email}:${code}`)

/** Emailed codes and the one-time proofs they give. Used by sign-up, PIN reset, restore, email change and admin sign-in. */
@Injectable()
export class EmailVerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly codes: EmailCodeRepository,
    private readonly mail: MailService,
    private readonly tokens: TokenService,
  ) {}

  /** The same answer whether or not the email has an account. */
  async sendCode(email: string) {
    const code = randomDigits(CODE.length)
    const { id } = await this.prisma.$transaction(async (tx) => {
      // One request per address at a time, so the limits below can't be raced.
      await lock(tx, `email-code:${email}`)
      const now = Date.now()
      const sent = await this.codes.sentSince(tx, email, new Date(now - 3_600_000))
      const wait = sent.length ? Math.ceil((sent[0].createdAt.getTime() + CODE.resendSeconds * 1_000 - now) / 1_000) : 0
      if (wait > 0) throw AuthErrors.tooSoon(wait)
      if (sent.length >= CODE.perHour) throw AuthErrors.tooManyCodes()
      return this.codes.create(tx, { email, codeHash: codeDigest(email, code), expiresAt: new Date(now + CODE.ttlSeconds * 1_000) })
    })
    try {
      await this.mail.send({
        to: email,
        subject: `${code} is your Meri code`,
        text: [
          `Your Meri code is ${code}`,
          `It expires in ${CODE.ttlSeconds / 60} minutes. Never share it with anyone: Meri will never ask you for it.`,
          'If you didn’t ask for this code, you can ignore this email.',
        ].join('\n\n'),
      })
    } catch (error) {
      // A code that was never sent must not count against the address's limits.
      await this.codes.delete(id)
      throw error
    }
    return {
      expiresInSeconds: CODE.ttlSeconds,
      resendAfterSeconds: CODE.resendSeconds,
      ...(this.mail.printsOnly ? { devCode: code } : {}),
    }
  }

  /** Checks the code and returns the proof. */
  async confirm(email: string, code: string): Promise<EmailProof> {
    // Any live code works: a resent email can arrive before the first one. At most CODE.perHour exist.
    const rows = await this.codes.liveUnverified(email, new Date())
    if (!rows.length) throw AuthErrors.codeExpired()
    // Tries are counted on the newest code, before comparing, so parallel guesses can't get extra tries.
    if (!(await this.codes.takeAttempt(rows[0].id, CODE.maxAttempts))) throw AuthErrors.tooManyAttempts()
    const expected = codeDigest(email, code)
    const match = rows.find((row) => sameDigest(row.codeHash, expected))
    if (!match || !(await this.codes.markVerified(match.id))) throw AuthErrors.wrongCode()
    return { email, codeId: match.id }
  }

  /** The proof as a token the app holds until it registers, resets the PIN, restores or changes its email. */
  async issueProof(proof: EmailProof) {
    const token = await this.tokens.sign(TOKEN_PURPOSE.emailProof, { email: proof.email, cid: proof.codeId }, PROOF_TTL_SECONDS)
    return { proof: token, expiresInSeconds: PROOF_TTL_SECONDS }
  }

  async readProof(token: string): Promise<EmailProof> {
    const claims = await this.tokens.verify<{ email?: unknown; cid?: unknown }>(TOKEN_PURPOSE.emailProof, token)
    if (typeof claims?.email !== 'string' || typeof claims.cid !== 'string') throw AuthErrors.verifyAgain()
    return { email: claims.email, codeId: claims.cid }
  }

  /** Checked before slow or counted work (hashing), so a used proof costs nothing. */
  async assertUnused(proof: EmailProof) {
    if (!(await this.codes.isUnused(proof.codeId, proof.email))) throw AuthErrors.verifyAgain()
  }

  async use(db: Db, proof: EmailProof) {
    if (!(await this.codes.use(db, proof.codeId, proof.email))) throw AuthErrors.verifyAgain()
  }
}
