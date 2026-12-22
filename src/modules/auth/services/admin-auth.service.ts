import { HttpStatus, Injectable } from '@nestjs/common'
import { env } from '../../../core/config/env'
import { PrismaService } from '../../../core/database/prisma.service'
import { AppError } from '../../../core/http/app-error'
import { MailService } from '../../../core/mail/mail.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { HashingService } from '../../../core/security/hashing.service'
import { randomToken, sha256 } from '../../../core/security/secrets'
import { TokenService } from '../../../core/security/token.service'
import { UsersService } from '../../users/services/users.service'
import { ADMIN_CHALLENGE_TTL_SECONDS, ADMIN_SESSION_HOURS, INVITE_TTL_HOURS, PASSWORD_MAX_TRIES, TOKEN_PURPOSE } from '../constants/auth.constants'
import { SignedIn } from '../events/signed-in.event'
import { AdminInviteRepository } from '../repositories/admin-invite.repository'
import { PhoneVerificationService } from './phone-verification.service'
import { publicUser } from './public-user'
import { SessionService } from './session.service'

type Credentials = { id: string; passwordHash: string | null }

const invalidCredentials = () => new AppError(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS', 'Email or password is not right.')
const locked = () =>
  new AppError(HttpStatus.FORBIDDEN, 'ACCOUNT_LOCKED', 'This account is locked after too many wrong passwords. Ask another super admin to invite you again.')
const signInAgain = () => new AppError(HttpStatus.UNAUTHORIZED, 'SIGN_IN_AGAIN', 'Please sign in again.')
const inviteInvalid = () => new AppError(HttpStatus.BAD_REQUEST, 'INVITE_INVALID', 'This invite link has expired or was already used. Ask for a new one.')

/** "+251911223344" → "+2519••••••44": enough to recognise one's own number. */
const maskPhone = (phone: string) => `${phone.slice(0, 5)}${'•'.repeat(phone.length - 7)}${phone.slice(-2)}`

/**
 * Super admins: email and password, then an SMS code on every sign-in. New admins are invited by email and prove their
 * phone before they can sign in; inviting an existing admin again resets their password and unlocks them.
 */
@Injectable()
export class AdminAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly phone: PhoneVerificationService,
    private readonly sessions: SessionService,
    private readonly invites: AdminInviteRepository,
    private readonly hashing: HashingService,
    private readonly tokens: TokenService,
    private readonly mail: MailService,
    private readonly events: EventBus,
  ) {}

  /** Step 1: the password. The same answer for unknown emails and wrong passwords. */
  async signIn(email: string, password: string) {
    const found = await this.users.findByEmail(email)
    const admin = found?.role === 'SUPER_ADMIN' ? found : null
    await this.checkPassword(admin, password)
    const sent = await this.phone.sendCode(admin!.phone)
    const challenge = await this.tokens.sign(TOKEN_PURPOSE.adminChallenge, { sub: admin!.id }, ADMIN_CHALLENGE_TTL_SECONDS)
    return { challenge, maskedPhone: maskPhone(admin!.phone), ...sent }
  }

  /** Step 2: the SMS code sent to the admin's phone. */
  async verify(challenge: string, code: string, device: string) {
    const claims = await this.tokens.verify<{ sub?: unknown }>(TOKEN_PURPOSE.adminChallenge, challenge)
    const admin = typeof claims?.sub === 'string' ? await this.users.findById(claims.sub) : null
    if (!admin || admin.role !== 'SUPER_ADMIN') throw signInAgain()
    const proof = await this.phone.confirm(admin.phone, code)
    return this.prisma.$transaction(async (tx) => {
      await this.phone.use(tx, proof)
      const { sessionId, tokens } = await this.sessions.start(tx, admin.id, device, new Date(Date.now() + ADMIN_SESSION_HOURS * 3_600_000))
      await this.events.publish(tx, SignedIn, { userId: admin.id, sessionId, device })
      return { user: publicUser(admin), ...tokens }
    })
  }

  async invite(invitedById: string, input: { name: string; email: string; phone: string }) {
    const existing = await this.users.findByEmail(input.email)
    const phoneOwner = await this.users.findByPhone(input.phone)
    if (phoneOwner && phoneOwner.id !== existing?.id) {
      throw new AppError(HttpStatus.CONFLICT, 'PHONE_TAKEN', 'This number belongs to another account. Use another number.', { phone: 'Already used.' })
    }
    const token = randomToken()
    const expiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 3_600_000)
    const { id } = await this.invites.replace({ ...input, tokenHash: sha256(token), invitedById, expiresAt })
    const link = `${env.ADMIN_SITE_URL}/accept-invite?token=${token}`
    try {
      await this.mail.send({
        to: input.email,
        subject: existing ? 'Reset your Meri admin password' : 'You’re invited to the Meri admin',
        text: `Hello ${input.name},\n\nOpen this link to ${existing ? 'set a new password' : 'set up your admin account'}. It works once and expires in ${INVITE_TTL_HOURS} hours:\n\n${link}\n\nIf you didn’t expect this, ignore this email.`,
      })
    } catch (error) {
      await this.invites.delete(id)
      throw error
    }
    return { email: input.email, expiresAt, ...(this.mail.printsOnly ? { devToken: token } : {}) }
  }

  /** The link proves the email, the SMS proof the phone. Then the admin exists (or is reset) and is signed in. */
  async acceptInvite(input: { token: string; proof: string; password: string; device: string }) {
    const invite = await this.invites.findPending(sha256(input.token))
    if (!invite) throw inviteInvalid()
    const proof = await this.phone.readProof(input.proof)
    if (proof.phone !== invite.phone) {
      throw new AppError(HttpStatus.BAD_REQUEST, 'PHONE_MISMATCH', 'Confirm the phone number the invite was sent for.', { proof: 'Different number.' })
    }
    await this.phone.assertUnused(proof)
    const passwordHash = await this.hashing.hash(input.password)
    const existing = await this.users.findByEmail(invite.email)
    return this.prisma.$transaction(async (tx) => {
      if (!(await this.invites.accept(tx, invite.id))) throw inviteInvalid()
      await this.phone.use(tx, proof)
      const details = { name: invite.name, phone: invite.phone, passwordHash }
      const admin = existing ? await this.users.resetAdmin(tx, existing.id, details) : await this.users.createAdmin(tx, { ...details, email: invite.email })
      if (existing) await this.sessions.signOutOthers(tx, existing.id)
      const { tokens } = await this.sessions.start(tx, admin.id, input.device, new Date(Date.now() + ADMIN_SESSION_HOURS * 3_600_000))
      return { user: publicUser(admin), ...tokens }
    })
  }

  /** Signed in: the current password counts as a try. Other sessions are signed out; this one stays. */
  async changePassword(userId: string, sessionId: string, currentPassword: string, newPassword: string) {
    const admin = await this.users.findById(userId)
    await this.checkPassword(admin, currentPassword)
    const passwordHash = await this.hashing.hash(newPassword)
    await this.prisma.$transaction(async (tx) => {
      await this.users.setCredential(tx, userId, { passwordHash })
      await this.sessions.signOutOthers(tx, userId, sessionId)
    })
  }

  /** Counts the try first, in one statement, so parallel guesses get no extra tries; the right password clears the count. */
  private async checkPassword(admin: Credentials | null, password: string) {
    if (admin && (await this.users.takeSignInTry(admin.id, PASSWORD_MAX_TRIES)) === null) throw locked()
    // Checked even without an account, so the answer takes the same time either way.
    if (!(await this.hashing.verify(admin?.passwordHash ?? null, password)) || !admin) throw invalidCredentials()
    await this.users.clearSignInTries(admin.id)
  }
}
