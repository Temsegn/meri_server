import { Injectable } from '@nestjs/common'
import { env } from '../../../core/config/env'
import { PrismaService } from '../../../core/database/prisma.service'
import { MailService } from '../../../core/mail/mail.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { HashingService } from '../../../core/security/hashing.service'
import { randomToken, sha256 } from '../../../core/security/secrets'
import { TokenService } from '../../../core/security/token.service'
import { toPublicUser } from '../../users/dto/public-user'
import { UsersService } from '../../users/services/users.service'
import { ADMIN_CHALLENGE_TTL_SECONDS, ADMIN_SESSION_HOURS, INVITE_TTL_HOURS, PASSWORD_MAX_TRIES, TOKEN_PURPOSE } from '../constants/auth.constants'
import { AuthErrors } from '../constants/auth.errors'
import { SignedIn } from '../events/signed-in.event'
import { AdminInviteRepository } from '../repositories/admin-invite.repository'
import { PhoneVerificationService } from './phone-verification.service'
import { SessionService } from './session.service'

/** "+251911223344" → "+2519••••••44": enough to recognise one's own number. */
const maskPhone = (phone: string) => `${phone.slice(0, 5)}${'•'.repeat(phone.length - 7)}${phone.slice(-2)}`

const adminSessionEnd = () => new Date(Date.now() + ADMIN_SESSION_HOURS * 3_600_000)

/**
 * Super admins: email and password, then an SMS code, on every sign-in. New admins are invited by email and prove their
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

  /** Step 1: the password. Unknown emails and wrong passwords get the same answer. */
  async signIn(email: string, password: string) {
    const admin = await this.checkPassword(await this.users.findCredentials({ email }), password)
    const sent = await this.phone.sendCode(admin.phone)
    const challenge = await this.tokens.sign(TOKEN_PURPOSE.adminChallenge, { sub: admin.id }, ADMIN_CHALLENGE_TTL_SECONDS)
    return { challenge, maskedPhone: maskPhone(admin.phone), ...sent }
  }

  /** Step 2: the SMS code sent to the admin's phone. */
  async verify(challenge: string, code: string, device: string) {
    const claims = await this.tokens.verify<{ sub?: unknown }>(TOKEN_PURPOSE.adminChallenge, challenge)
    const admin = typeof claims?.sub === 'string' ? await this.users.findCredentials({ id: claims.sub }) : null
    if (admin?.role !== 'SUPER_ADMIN') throw AuthErrors.signInAgain()
    const proof = await this.phone.confirm(admin.phone, code)
    return this.prisma.$transaction(async (tx) => {
      await this.phone.use(tx, proof)
      const { sessionId, tokens } = await this.sessions.start(tx, admin.id, device, adminSessionEnd())
      await this.events.publish(tx, SignedIn, { userId: admin.id, sessionId, device })
      return { user: toPublicUser(admin), ...tokens }
    })
  }

  async invite(invitedById: string, input: { name: string; email: string; phone: string }) {
    const existing = await this.users.findCredentials({ email: input.email })
    const phoneOwner = await this.users.findCredentials({ phone: input.phone })
    if (phoneOwner && phoneOwner.id !== existing?.id) throw AuthErrors.phoneBelongsToOther()

    const token = randomToken()
    const expiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 3_600_000)
    const { id } = await this.prisma.$transaction((tx) => this.invites.replace(tx, { ...input, tokenHash: sha256(token), invitedById, expiresAt }))
    try {
      await this.mail.send({
        to: input.email,
        subject: existing ? 'Reset your Meri admin password' : 'You’re invited to the Meri admin',
        text: [
          `Hello ${input.name},`,
          `Open this link to ${existing ? 'set a new password' : 'set up your admin account'}. It works once and expires in ${INVITE_TTL_HOURS} hours:`,
          `${env.ADMIN_SITE_URL}/accept-invite?token=${token}`,
          'If you didn’t expect this, ignore this email.',
        ].join('\n\n'),
      })
    } catch (error) {
      // An invite that was never sent must not replace one that was.
      await this.invites.delete(id)
      throw error
    }
    return { email: input.email, expiresAt, ...(this.mail.printsOnly ? { devToken: token } : {}) }
  }

  /** The link proves the email and the SMS proof the phone. Then the admin exists (or is reset) and is signed in. */
  async acceptInvite(input: { token: string; proof: string; password: string; device: string }) {
    const invite = await this.invites.findPending(sha256(input.token))
    if (!invite) throw AuthErrors.inviteInvalid()
    const proof = await this.phone.readProof(input.proof)
    if (proof.phone !== invite.phone) throw AuthErrors.phoneMismatch()
    await this.phone.assertUnused(proof)
    const passwordHash = await this.hashing.hash(input.password)
    const existing = await this.users.findCredentials({ email: invite.email })

    return this.prisma.$transaction(async (tx) => {
      if (!(await this.invites.accept(tx, invite.id))) throw AuthErrors.inviteInvalid()
      await this.phone.use(tx, proof)
      const details = { name: invite.name, phone: invite.phone, passwordHash }
      const admin = existing ? await this.users.resetAdmin(tx, existing.id, details) : await this.users.createAdmin(tx, { ...details, email: invite.email })
      if (existing) await this.sessions.signOutOthers(tx, existing.id)
      const { tokens } = await this.sessions.start(tx, admin.id, input.device, adminSessionEnd())
      return { user: admin, ...tokens }
    })
  }

  /** Signed in: the current password counts as a try. Other sessions are signed out; this one stays. */
  async changePassword(userId: string, sessionId: string, currentPassword: string, newPassword: string) {
    const admin = await this.checkPassword(await this.users.findCredentials({ id: userId }), currentPassword)
    const passwordHash = await this.hashing.hash(newPassword)
    await this.prisma.$transaction(async (tx) => {
      await this.users.setCredential(tx, admin.id, { passwordHash })
      await this.sessions.signOutOthers(tx, admin.id, sessionId)
    })
  }

  /**
   * Returns the admin when the password is right. Counts the try before comparing, so parallel guesses get no extra
   * tries, and compares even without an account, so the answer takes the same time either way.
   */
  private async checkPassword<T extends { id: string; role: string; passwordHash: string | null }>(user: T | null, password: string) {
    const admin = user?.role === 'SUPER_ADMIN' ? user : null
    if (admin && (await this.users.takeSignInTry(admin.id, PASSWORD_MAX_TRIES)) === null) throw AuthErrors.accountLocked()
    const matches = await this.hashing.verify(admin?.passwordHash ?? null, password)
    if (!admin || !matches) throw AuthErrors.invalidCredentials()
    await this.users.clearSignInTries(admin.id)
    return admin
  }
}
