import { HttpStatus, Injectable } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { hash, verify } from '@node-rs/argon2'
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import type { Role, User } from '@prisma/client'
import { env } from '../config/env'
import { fail } from '../common/errors'
import { MailService } from '../mail/mail.service'
import { PrismaService } from '../prisma/prisma.service'

export type AccessPayload = { sub: string; sid: string; role: Role }
type ClientInfo = { userAgent?: string; ip?: string }

const RESET_TTL_MINUTES = 15
const RESET_MAX_ATTEMPTS = 5

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)

const resetEmailText = (name: string, code: string) =>
  `Hi ${name},\n\nYour password reset code is: ${code}\n\nEnter it in the Meri app or on MeriBoost. It expires in ${RESET_TTL_MINUTES} minutes.\nIf you did not ask to reset your password, you can ignore this email.`

const resetEmailHtml = (name: string, code: string) => `<!doctype html><html><body style="margin:0;background:#f4f8fb;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<div style="max-width:460px;margin:0 auto;padding:32px 20px">
<div style="background:#ffffff;border-radius:16px;padding:28px;border:1px solid #e2e8f0">
<p style="margin:0 0 12px;font-size:15px">Hi ${escapeHtml(name)},</p>
<p style="margin:0 0 20px;font-size:15px;line-height:1.5">Use this code to reset your password:</p>
<div style="font-size:34px;font-weight:700;letter-spacing:10px;text-align:center;background:#eef6fc;color:#0b5c8c;border-radius:12px;padding:16px 0;margin:0 0 20px">${code}</div>
<p style="margin:0 0 8px;font-size:13px;color:#475569;line-height:1.5">It expires in ${RESET_TTL_MINUTES} minutes. Enter it in the Meri app or on MeriBoost.</p>
<p style="margin:0;font-size:13px;color:#475569;line-height:1.5">If you didn't ask to reset your password, you can ignore this email.</p>
</div></div></body></html>`

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

export const publicUser = (user: User) => ({
  id: user.id,
  email: user.email,
  name: user.name,
  phone: user.phone,
  role: user.role,
  status: user.status,
  createdAt: user.createdAt,
  hasPassword: Boolean(user.passwordHash),
  hasGoogle: Boolean(user.googleId),
})

@Injectable()
export class AuthService {
  /** Verified against for unknown emails so response time does not reveal which emails exist. */
  private readonly dummyHash = hash(randomBytes(16).toString('hex'))

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly mail: MailService,
  ) {}

  async signUp(input: { name: string; email: string; password: string; phone?: string }, client: ClientInfo) {
    const email = input.email.trim().toLowerCase()
    const existing = await this.prisma.user.findUnique({ where: { email }, select: { passwordHash: true, googleId: true } })
    if (existing) {
      const googleOnly = !existing.passwordHash && existing.googleId
      fail(
        HttpStatus.CONFLICT,
        'EMAIL_TAKEN',
        googleOnly ? 'This email already has an account that uses Google. Tap “Continue with Google” to sign in.' : 'An account with this email already exists. Sign in instead.',
        { email: googleOnly ? 'Registered with Google.' : 'This email is already registered.' },
      )
    }
    const user = await this.prisma.user.create({
      data: { email, name: input.name.trim(), phone: input.phone?.trim() || null, passwordHash: await hash(input.password) },
    })
    return { user, ...(await this.startSession(user, client)) }
  }

  async signIn(input: { email: string; password: string }, client: ClientInfo) {
    const user = await this.prisma.user.findUnique({ where: { email: input.email.trim().toLowerCase() } })
    const valid = await verify(user?.passwordHash ?? (await this.dummyHash), input.password).catch(() => false)
    if (user && !user.passwordHash && user.googleId) {
      fail(
        HttpStatus.UNAUTHORIZED,
        'GOOGLE_ACCOUNT',
        'This account signs in with Google. Tap “Continue with Google”, or use “Forgot password?” to add a password.',
      )
    }
    if (!user || !valid) fail(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')
    if (user.status === 'SUSPENDED') fail(HttpStatus.FORBIDDEN, 'SUSPENDED', 'This account has been suspended. Contact support.')
    return { user, ...(await this.startSession(user, client)) }
  }

  /** Rotates the refresh token and issues a new access token. */
  async refresh(refreshToken: string | undefined) {
    if (!refreshToken) fail(HttpStatus.UNAUTHORIZED, 'UNAUTHENTICATED', 'Please sign in.')
    const session = await this.prisma.session.findUnique({
      where: { refreshTokenHash: sha256(refreshToken) },
      include: { user: true },
    })
    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      fail(HttpStatus.UNAUTHORIZED, 'SESSION_EXPIRED', 'Your session has ended. Please sign in again.')
    }
    if (session.user.status === 'SUSPENDED') {
      await this.revoke(session.id)
      fail(HttpStatus.FORBIDDEN, 'SUSPENDED', 'This account has been suspended. Contact support.')
    }
    const nextRefresh = randomBytes(32).toString('base64url')
    await this.prisma.session.update({
      where: { id: session.id },
      data: { refreshTokenHash: sha256(nextRefresh), lastUsedAt: new Date() },
    })
    return { user: session.user, accessToken: this.signAccess(session.user, session.id), refreshToken: nextRefresh }
  }

  async signOut(refreshToken: string | undefined) {
    if (!refreshToken) return
    await this.prisma.session.updateMany({
      where: { refreshTokenHash: sha256(refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    })
  }

  /**
   * Google sign-in: match by Google id, else link the account with the same (verified) email, else create a customer.
   */
  async googleSignIn(profile: { sub: string; email: string; name: string }, client: ClientInfo) {
    const email = profile.email.trim().toLowerCase()
    const find = async () => {
      const byGoogle = await this.prisma.user.findUnique({ where: { googleId: profile.sub } })
      if (byGoogle) return byGoogle
      // Same verified email: link Google to the existing account (sign-in), so people never end up with two accounts.
      const existing = await this.prisma.user.findUnique({ where: { email } })
      return existing ? this.prisma.user.update({ where: { id: existing.id }, data: { googleId: profile.sub } }) : null
    }
    let user = await find()
    if (!user) {
      try {
        // First time with Google: this is the sign-up.
        user = await this.prisma.user.create({ data: { email, name: profile.name.trim().slice(0, 80) || email.split('@')[0], googleId: profile.sub } })
      } catch (error) {
        // A double tap can race two creates; the second one finds the account the first made.
        if ((error as { code?: string }).code !== 'P2002') throw error
        user = await find()
        if (!user) throw error
      }
    }
    if (user.status === 'SUSPENDED') fail(HttpStatus.FORBIDDEN, 'SUSPENDED', 'This account has been suspended. Contact support.')
    return { user, ...(await this.startSession(user, client)) }
  }

  /** Verifies the current password, stores the new one and signs out every other device. */
  async changePassword(userId: string, sessionId: string, input: { currentPassword: string; newPassword: string }) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } })
    // Accounts created with Google have no password yet: they may set one without a current password.
    if (user.passwordHash && !(await verify(user.passwordHash, input.currentPassword).catch(() => false))) {
      fail(HttpStatus.BAD_REQUEST, 'VALIDATION', 'Your current password is incorrect.', { currentPassword: 'Incorrect password.' })
    }
    if (input.currentPassword === input.newPassword) {
      fail(HttpStatus.BAD_REQUEST, 'VALIDATION', 'Choose a password you have not used here.', { newPassword: 'Must differ from the current one.' })
    }
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await hash(input.newPassword) } }),
      this.prisma.session.updateMany({ where: { userId, id: { not: sessionId }, revokedAt: null }, data: { revokedAt: new Date() } }),
    ])
  }

  /** Changes the sign-in email. Needs the current password (when the account has one). */
  async changeEmail(userId: string, input: { newEmail: string; currentPassword: string }) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } })
    if (user.passwordHash && !(await verify(user.passwordHash, input.currentPassword).catch(() => false))) {
      fail(HttpStatus.BAD_REQUEST, 'VALIDATION', 'Your current password is incorrect.', { currentPassword: 'Incorrect password.' })
    }
    if (input.newEmail === user.email) {
      fail(HttpStatus.BAD_REQUEST, 'VALIDATION', 'That is already your email.', { newEmail: 'Same as the current email.' })
    }
    const taken = await this.prisma.user.findUnique({ where: { email: input.newEmail }, select: { id: true } })
    if (taken) fail(HttpStatus.CONFLICT, 'VALIDATION', 'Another account already uses this email.', { newEmail: 'Already in use.' })
    return this.prisma.user.update({ where: { id: userId }, data: { email: input.newEmail } })
  }

  // ── Forgot password (6-digit code by email) ──

  /** Emails a reset code if the account exists. Always returns quietly so the response never reveals which emails exist. */
  async requestPasswordReset(emailInput: string) {
    // Checked before looking the email up, so this answer reveals nothing about accounts.
    if (!this.mail.enabled && env.NODE_ENV === 'production') {
      fail(HttpStatus.SERVICE_UNAVAILABLE, 'EMAIL_UNAVAILABLE', 'Password reset emails are not available right now. Please try again later.')
    }
    const email = emailInput.trim().toLowerCase()
    const user = await this.prisma.user.findUnique({ where: { email } })
    if (!user || user.status === 'SUSPENDED') return

    // At most one new code per minute per account.
    const recent = await this.prisma.passwordReset.findFirst({ where: { userId: user.id, createdAt: { gt: new Date(Date.now() - 60_000) } } })
    if (recent) return

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
    const [, created] = await this.prisma.$transaction([
      this.prisma.passwordReset.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } }),
      this.prisma.passwordReset.create({
        data: { userId: user.id, codeHash: this.hashCode(user.id, code), expiresAt: new Date(Date.now() + RESET_TTL_MINUTES * 60_000) },
      }),
    ])
    const sent = await this.mail.send(user.email, `${code} is your MeriBoost reset code`, resetEmailText(user.name, code), {
      html: resetEmailHtml(user.name, code),
      footer: '— Meri · MeriBoost',
    })
    if (!sent && this.mail.enabled) {
      // Don't leave the user waiting for an email that never left, and don't block their retry with the 1-minute limit.
      await this.prisma.passwordReset.delete({ where: { id: created.id } }).catch(() => undefined)
      fail(HttpStatus.SERVICE_UNAVAILABLE, 'EMAIL_FAILED', 'We couldn’t send the email just now. Please try again in a moment.')
    }
  }

  /** Checks the code, sets the new password, signs out every device and starts a new session. */
  async resetPassword(input: { email: string; code: string; newPassword: string }, client: ClientInfo) {
    const invalid = () => fail(HttpStatus.BAD_REQUEST, 'INVALID_CODE', 'That code is not valid. Check the email or request a new code.', { code: 'Invalid code.' })
    const user = await this.prisma.user.findUnique({ where: { email: input.email.trim().toLowerCase() } })
    if (!user) return invalid()
    if (user.status === 'SUSPENDED') fail(HttpStatus.FORBIDDEN, 'SUSPENDED', 'This account has been suspended. Contact support.')

    const reset = await this.prisma.passwordReset.findFirst({
      where: { userId: user.id, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    })
    if (!reset) fail(HttpStatus.BAD_REQUEST, 'CODE_EXPIRED', 'This code has expired. Request a new one.', { code: 'Expired — request a new code.' })
    if (reset.attempts >= RESET_MAX_ATTEMPTS) {
      fail(HttpStatus.TOO_MANY_REQUESTS, 'TOO_MANY_ATTEMPTS', 'Too many wrong codes. Request a new one.', { code: 'Request a new code.' })
    }

    const expected = Buffer.from(reset.codeHash, 'hex')
    const actual = Buffer.from(this.hashCode(user.id, input.code.trim()), 'hex')
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      await this.prisma.passwordReset.update({ where: { id: reset.id }, data: { attempts: { increment: 1 } } })
      return invalid()
    }

    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hash(input.newPassword) } }),
      this.prisma.passwordReset.update({ where: { id: reset.id }, data: { usedAt: new Date() } }),
      this.prisma.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ])
    return { user, ...(await this.startSession(user, client)) }
  }

  /** HMAC keyed with the server secret, so a database leak does not expose working codes. */
  private hashCode(userId: string, code: string) {
    return createHmac('sha256', env.JWT_SECRET).update(`${userId}:${code}`).digest('hex')
  }

  revoke(sessionId: string) {
    return this.prisma.session.update({ where: { id: sessionId }, data: { revokedAt: new Date() } })
  }

  private async startSession(user: User, client: ClientInfo) {
    const refreshToken = randomBytes(32).toString('base64url')
    const session = await this.prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash: sha256(refreshToken),
        userAgent: client.userAgent?.slice(0, 300),
        ip: client.ip,
        expiresAt: new Date(Date.now() + env.SESSION_TTL_DAYS * 86_400_000),
      },
    })
    return { accessToken: this.signAccess(user, session.id), refreshToken }
  }

  private signAccess(user: User, sessionId: string) {
    const payload: AccessPayload = { sub: user.id, sid: sessionId, role: user.role }
    return this.jwt.sign(payload)
  }
}
