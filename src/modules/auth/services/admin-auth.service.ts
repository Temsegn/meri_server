import { Injectable, type OnModuleInit } from '@nestjs/common'
import { AuditService } from '../../../core/audit/audit.service'
import { env } from '../../../core/config/env'
import type { Db } from '../../../core/database/db'
import { PrismaService } from '../../../core/database/prisma.service'
import { AppError } from '../../../core/http/app-error'
import { MailService } from '../../../core/mail/mail.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { JobQueue } from '../../../core/queue/job-queue.service'
import { randomToken, sha256 } from '../../../core/security/secrets'
import { TokenService } from '../../../core/security/token.service'
import { UsersService } from '../../users/services/users.service'
import { ADMIN_CHALLENGE_TTL_SECONDS, ADMIN_SESSION_HOURS, INVITE_TTL_HOURS, PASSWORD_MAX_TRIES, TOKEN_PURPOSE } from '../constants/auth.constants'
import { AuthErrors } from '../constants/auth.errors'
import { SignedIn } from '../events/signed-in.event'
import { AdminInviteRepository } from '../repositories/admin-invite.repository'
import { CredentialService } from './credential.service'
import { EmailVerificationService } from './email-verification.service'
import { SessionService } from './session.service'

/** "abebe@example.com" → "ab•••@example.com": enough to recognise one's own address. */
export const maskEmail = (email: string) => {
  const [name, domain] = email.split('@')
  return `${name.slice(0, 2)}${'•'.repeat(Math.max(name.length - 2, 1))}@${domain}`
}

/** "hana.g@example.com" → "Hana G", until the admin is called something else. */
const nameFrom = (email: string) => {
  const words = email.split('@')[0].split(/[^\p{L}]+/u).filter(Boolean)
  return words.map((word) => word[0].toUpperCase() + word.slice(1)).join(' ').slice(0, 80) || email
}

const RESET_JOB = 'auth.admin-password-reset'

const adminSessionEnd = () => new Date(Date.now() + ADMIN_SESSION_HOURS * 3_600_000)

/**
 * Super admins: email and password, then a code emailed to them, on every sign-in. New admins are invited by email;
 * the link proves the address and sets the password. A new invite for an existing admin is a reset link that works the
 * same way. A forgotten password is reset with an emailed code. Both unlock the account.
 */
@Injectable()
export class AdminAuthService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly email: EmailVerificationService,
    private readonly sessions: SessionService,
    private readonly invites: AdminInviteRepository,
    private readonly credentials: CredentialService,
    private readonly tokens: TokenService,
    private readonly mail: MailService,
    private readonly events: EventBus,
    private readonly jobs: JobQueue,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    this.jobs.handle(RESET_JOB, (payload: { email: string }) => this.sendResetCode(payload), { maxAttempts: 3 })
  }

  /** Step 1: the password. Unknown emails and wrong passwords get the same answer. */
  async signIn(email: string, password: string) {
    const admin = await this.checkPassword(await this.users.find({ email }), password)
    const sent = await this.email.sendCode(admin.email)
    const challenge = await this.tokens.sign(TOKEN_PURPOSE.adminChallenge, { sub: admin.id }, ADMIN_CHALLENGE_TTL_SECONDS)
    return { challenge, maskedEmail: maskEmail(admin.email), ...sent }
  }

  /** Step 2: the code emailed to the admin. */
  async verify(challenge: string, code: string, device: string) {
    const claims = await this.tokens.verify<{ sub?: unknown }>(TOKEN_PURPOSE.adminChallenge, challenge)
    const admin = typeof claims?.sub === 'string' ? await this.users.find({ id: claims.sub }) : null
    if (admin?.role !== 'SUPER_ADMIN') throw AuthErrors.signInAgain()
    const proof = await this.email.confirm(admin.email, code)
    return this.prisma.$transaction(async (tx) => {
      await this.email.use(tx, proof)
      const { sessionId, tokens } = await this.sessions.start(tx, admin.id, device, adminSessionEnd())
      await this.events.publish(tx, SignedIn, { userId: admin.id, sessionId, device })
      return { user: admin, ...tokens }
    })
  }

  async invite(invitedById: string, { email, name }: { name?: string; email: string }) {
    const existing = await this.users.find({ email })
    if (existing?.role === 'USER') throw AuthErrors.emailOfAppUser()
    const invite = { email, name: name ?? existing?.name ?? nameFrom(email), invitedById }
    const link = await this.prisma.$transaction(async (tx) => {
      await this.audit.record({ actorId: invitedById, action: existing ? 'team.reset' : 'team.invite', detail: { email } }, tx)
      return this.createLink(tx, invite, INVITE_TTL_HOURS)
    })
    await this.mailLink(existing ? 'reset' : 'invite', invite, link)
    return { email, expiresAt: link.expiresAt, ...(this.mail.printsOnly ? { devToken: link.token } : {}) }
  }

  async cancelInvite(adminId: string, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const invite = await this.invites.cancel(tx, id)
      if (!invite) throw AuthErrors.inviteGone()
      await this.audit.record({ actorId: adminId, action: 'team.cancel-invite', detail: invite }, tx)
    })
  }

  /** Answers at once and the same for every email; a job emails the code only if the email is an admin's. */
  async forgotPassword(email: string) {
    await this.jobs.add(RESET_JOB, { email })
  }

  private async sendResetCode({ email }: { email: string }) {
    const admin = await this.users.find({ email })
    if (admin?.role !== 'SUPER_ADMIN') return
    try {
      await this.email.sendCode(email)
    } catch (error) {
      // Asked again too soon: the code already sent still works.
      if (!(error instanceof AppError && error.getStatus() === 429)) throw error
    }
  }

  /** The emailed code gives a one-time proof. Every failure gets one answer, so it never tells who is an admin. */
  async verifyReset(email: string, code: string) {
    const admin = await this.users.find({ email })
    if (admin?.role !== 'SUPER_ADMIN') throw AuthErrors.resetCodeInvalid()
    const proof = await this.email.confirm(admin.email, code).catch((error: unknown) => {
      throw error instanceof AppError ? AuthErrors.resetCodeInvalid() : error
    })
    return this.email.issueProof(proof)
  }

  /**
   * The proof and a new password. It unlocks the account and ends every session, but signs nobody in: signing in still
   * takes the password and a new code.
   */
  async resetPassword(token: string, newPassword: string) {
    const proof = await this.email.readProof(token)
    const admin = await this.users.find({ email: proof.email })
    if (admin?.role !== 'SUPER_ADMIN') throw AuthErrors.verifyAgain()
    await this.email.assertUnused(proof)
    const password = await this.credentials.hash('password', newPassword)
    await this.prisma.$transaction(async (tx) => {
      await this.email.use(tx, proof)
      await this.credentials.save(tx, admin.id, password)
      await this.sessions.signOutOthers(tx, admin.id)
    })
  }

  /** A one-time link; only its hash is stored, and it replaces any earlier unused link for the email. */
  private async createLink(db: Db, invite: { name: string; email: string; invitedById: string }, ttlHours: number) {
    const token = randomToken()
    const expiresAt = new Date(Date.now() + ttlHours * 3_600_000)
    const { id } = await this.invites.replace(db, { ...invite, tokenHash: sha256(token), expiresAt })
    return { id, token, ttlHours, expiresAt }
  }

  /** A link that was never sent must not replace one that was. */
  private async mailLink(kind: 'invite' | 'reset', invite: { name: string; email: string }, link: { id: string; token: string; ttlHours: number }) {
    const expires = `${link.ttlHours} hour${link.ttlHours === 1 ? '' : 's'}`
    try {
      await this.mail.send({
        to: invite.email,
        subject: kind === 'reset' ? 'Reset your Meri admin password' : 'You’re invited to the Meri admin',
        text: [
          `Hello ${invite.name},`,
          `Open this link to ${kind === 'reset' ? 'set a new password' : 'set up your admin account'}. It works once and expires in ${expires}:`,
          `${env.ADMIN_SITE_URL}/accept-invite?token=${link.token}`,
          'If you didn’t ask for this, ignore this email. Nothing changes until the link is used.',
        ].join('\n\n'),
      })
    } catch (error) {
      await this.invites.delete(link.id)
      throw error
    }
  }

  /** The emailed link proves the address. Then the admin exists (or is reset) and is signed in. */
  async acceptInvite(input: { token: string; password: string; device: string }) {
    const invite = await this.invites.findPending(sha256(input.token))
    if (!invite) throw AuthErrors.inviteInvalid()
    const password = await this.credentials.hash('password', input.password)
    const existing = await this.users.find({ email: invite.email })

    return this.prisma.$transaction(async (tx) => {
      if (!(await this.invites.accept(tx, invite.id))) throw AuthErrors.inviteInvalid()
      const admin = existing
        ? await this.users.updateAdmin(tx, existing.id, { name: invite.name })
        : await this.users.createAdmin(tx, { name: invite.name, email: invite.email })
      await this.credentials.save(tx, admin.id, password)
      if (existing) await this.sessions.signOutOthers(tx, existing.id)
      else await this.audit.record({ actorId: admin.id, action: 'team.join', detail: { email: invite.email } }, tx)
      const { tokens } = await this.sessions.start(tx, admin.id, input.device, adminSessionEnd())
      return { user: admin, ...tokens }
    })
  }

  /** Signed in: the current password counts as a try. Other sessions are signed out; this one stays. */
  async changePassword(userId: string, sessionId: string, currentPassword: string, newPassword: string) {
    await this.credentials.assertPassword(userId, currentPassword, 'currentPassword')
    const password = await this.credentials.hash('password', newPassword)
    await this.prisma.$transaction(async (tx) => {
      await this.credentials.save(tx, userId, password)
      await this.sessions.signOutOthers(tx, userId, sessionId)
      await this.audit.record({ actorId: userId, action: 'team.password' }, tx)
    })
  }

  /** The admin when the password is right. Unknown emails and app users get the same answer, in the same time. */
  private async checkPassword<T extends { id: string; role: string }>(user: T | null, password: string) {
    const admin = user?.role === 'SUPER_ADMIN' ? user : null
    const result = await this.credentials.check(admin?.id ?? null, 'password', password, PASSWORD_MAX_TRIES)
    if (result.ok && admin) return admin
    throw !result.ok && result.locked ? AuthErrors.accountLocked() : AuthErrors.invalidCredentials()
  }
}
