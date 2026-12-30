import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { UsersService } from '../../users/services/users.service'
import { PIN_MAX_TRIES } from '../constants/auth.constants'
import { AuthErrors } from '../constants/auth.errors'
import { PinChanged } from '../events/pin-changed.event'
import { SignedIn } from '../events/signed-in.event'
import { CredentialService } from './credential.service'
import { EmailVerificationService } from './email-verification.service'
import { SessionService } from './session.service'

/** Deleted comes first: a deleted account can be restored, and restore then tells about a suspension. */
const unusableError = (account: { deleted: boolean; suspendReason: string | null }) =>
  account.deleted ? AuthErrors.accountDeleted() : AuthErrors.accountSuspended(account.suspendReason)

/**
 * App users. Sign-up: an emailed code proves the address, then name and a 6-digit PIN. Sign-in, on any device:
 * email and PIN, no code. A forgotten or locked PIN, and restoring a deleted account, go through an emailed code.
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailVerificationService,
    private readonly sessions: SessionService,
    private readonly users: UsersService,
    private readonly credentials: CredentialService,
    private readonly events: EventBus,
  ) {}

  /**
   * Only the person holding the inbox learns whether it has an account, so the app shows "create account",
   * "reset PIN" or, for a deleted account, "restore".
   */
  async verifyCode(email: string, code: string) {
    const proof = await this.email.issueProof(await this.email.confirm(email, code))
    const user = await this.users.find({ email })
    if (!user) {
      const unusable = await this.users.findUnusable(email)
      if (!unusable) return { ...proof, registered: false }
      const firstName = unusable.name.split(' ')[0]
      if (unusable.deleted) return { ...proof, registered: true, deleted: true, firstName }
      return { ...proof, registered: true, suspended: unusable.suspended, firstName }
    }
    if (user.role !== 'USER') return { ...proof, registered: true }
    return { ...proof, registered: true, firstName: user.name.split(' ')[0], pinLocked: await this.credentials.isLocked(user.id, PIN_MAX_TRIES) }
  }

  async register(input: { proof: string; name: string; pin: string; device: string }) {
    const proof = await this.email.readProof(input.proof)
    await this.email.assertUnused(proof)
    const unusable = await this.users.findUnusable(proof.email)
    if (unusable) throw unusableError(unusable)
    const pin = await this.credentials.hash('pin', input.pin)
    return this.prisma.$transaction(async (tx) => {
      await this.email.use(tx, proof)
      const user = await this.users.create(tx, { email: proof.email, name: input.name })
      await this.credentials.save(tx, user.id, pin)
      const { tokens } = await this.sessions.start(tx, user.id, input.device)
      return { user, ...tokens }
    })
  }

  /**
   * Email and PIN. An unknown email, an admin's email and a wrong PIN get the same answer in the same time, so
   * sign-in never tells who has an account. Only after the right PIN does it say an account is deleted or suspended.
   * Wrong PINs count against the account; the 5th locks it until a reset with an emailed code.
   * An account is signed in on one device at a time: every other session ends here.
   */
  async signIn(input: { email: string; pin: string; device: string }) {
    const user = await this.users.find({ email: input.email })
    const unusable = user ? null : await this.users.findUnusable(input.email)
    const accountId = user?.role === 'USER' ? user.id : unusable?.role === 'USER' ? unusable.id : null
    const result = await this.credentials.check(accountId, 'pin', input.pin, PIN_MAX_TRIES)
    if (!result.ok) throw accountId && (result.locked || result.triesLeft === 0) ? AuthErrors.pinLocked() : AuthErrors.wrongEmailOrPin()
    if (!user) throw unusableError(unusable!)
    return this.prisma.$transaction(async (tx) => {
      const { sessionId, tokens } = await this.sessions.start(tx, user.id, input.device)
      // One phone at a time: signing in here ends the session on every other device.
      await this.sessions.signOutOthers(tx, user.id, sessionId)
      await this.events.publish(tx, SignedIn, { userId: user.id, sessionId, device: input.device })
      return { user, ...tokens }
    })
  }

  /** Forgot or locked PIN: the emailed code is enough. Every device is signed out, then this one is signed in. */
  async resetPin(input: { proof: string; pin: string; device: string }) {
    const proof = await this.email.readProof(input.proof)
    await this.email.assertUnused(proof)
    const user = await this.appUser(proof.email)
    const pin = await this.credentials.hash('pin', input.pin)
    return this.prisma.$transaction(async (tx) => {
      await this.email.use(tx, proof)
      await this.credentials.save(tx, user.id, pin)
      await this.sessions.signOutOthers(tx, user.id)
      const { tokens } = await this.sessions.start(tx, user.id, input.device)
      await this.events.publish(tx, PinChanged, { userId: user.id, how: 'reset' })
      return { user, ...tokens }
    })
  }

  /** A deleted account, back with a new PIN: users restores its record, auth sets the PIN and signs this device in. */
  async restore(input: { proof: string; pin: string; device: string }) {
    const proof = await this.email.readProof(input.proof)
    await this.email.assertUnused(proof)
    const account = await this.users.findUnusable(proof.email)
    if (!account?.deleted) throw AuthErrors.nothingToRestore()
    if (account.suspended) throw AuthErrors.accountSuspended(account.suspendReason)
    const pin = await this.credentials.hash('pin', input.pin)
    return this.prisma.$transaction(async (tx) => {
      await this.email.use(tx, proof)
      const user = await this.users.restore(tx, account.id)
      await this.credentials.save(tx, user.id, pin)
      const { sessionId, tokens } = await this.sessions.start(tx, user.id, input.device)
      await this.sessions.signOutOthers(tx, user.id, sessionId)
      await this.events.publish(tx, SignedIn, { userId: user.id, sessionId, device: input.device })
      return { user, ...tokens }
    })
  }

  /** Signed in: the current PIN counts as a try, like sign-in. Other devices are signed out; this one stays. */
  async changePin(userId: string, sessionId: string, currentPin: string, newPin: string) {
    const user = await this.users.find({ id: userId })
    if (user?.role !== 'USER') throw AuthErrors.noPin()
    await this.credentials.assertPin(user.id, currentPin, 'currentPin', true)
    const pin = await this.credentials.hash('pin', newPin)
    await this.prisma.$transaction(async (tx) => {
      await this.credentials.save(tx, user.id, pin)
      await this.sessions.signOutOthers(tx, user.id, sessionId)
      await this.events.publish(tx, PinChanged, { userId: user.id, how: 'change' })
    })
  }

  /** The app account for this email. Super admins use the admin sign-in. */
  private async appUser(email: string) {
    const user = await this.users.find({ email })
    if (!user) {
      const unusable = await this.users.findUnusable(email)
      throw unusable ? unusableError(unusable) : AuthErrors.notRegistered()
    }
    if (user.role !== 'USER') throw AuthErrors.useAdminSignIn()
    return user
  }
}
