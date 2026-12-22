import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { UsersService } from '../../users/services/users.service'
import { PIN_MAX_TRIES } from '../constants/auth.constants'
import { AuthErrors } from '../constants/auth.errors'
import { PinChanged } from '../events/pin-changed.event'
import { SignedIn } from '../events/signed-in.event'
import { PhoneVerificationService } from './phone-verification.service'
import { CredentialService } from './credential.service'
import { SessionService } from './session.service'

/** App users: SMS code, then name and PIN to register, or the PIN to sign in. */
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly phone: PhoneVerificationService,
    private readonly sessions: SessionService,
    private readonly users: UsersService,
    private readonly credentials: CredentialService,
    private readonly events: EventBus,
  ) {}

  /** Only the person holding the phone learns whether it has an account, so the app shows "create account" or "enter PIN". */
  async verifyCode(phone: string, code: string) {
    const proof = await this.phone.issueProof(await this.phone.confirm(phone, code))
    const user = await this.users.find({ phone })
    if (user?.role !== 'USER') return { ...proof, registered: Boolean(user) }
    return { ...proof, registered: true, firstName: user.name.split(' ')[0], pinLocked: await this.credentials.isLocked(user.id, PIN_MAX_TRIES) }
  }

  async register(input: { proof: string; name: string; pin: string; device: string }) {
    const proof = await this.phone.readProof(input.proof)
    await this.phone.assertUnused(proof)
    const pin = await this.credentials.hash('pin', input.pin)
    return this.prisma.$transaction(async (tx) => {
      await this.phone.use(tx, proof)
      const user = await this.users.create(tx, { phone: proof.phone, name: input.name })
      await this.credentials.save(tx, user.id, pin)
      const { tokens } = await this.sessions.start(tx, user.id, input.device)
      return { user, ...tokens }
    })
  }

  /** A wrong PIN doesn't use up the proof, so a typo doesn't cost another SMS. */
  async signIn(input: { proof: string; pin: string; device: string }) {
    const proof = await this.phone.readProof(input.proof)
    await this.phone.assertUnused(proof)
    const user = await this.appUser(proof.phone)
    await this.checkPin(user.id, input.pin, 'pin')
    return this.prisma.$transaction(async (tx) => {
      await this.phone.use(tx, proof)
      const { sessionId, tokens } = await this.sessions.start(tx, user.id, input.device)
      await this.events.publish(tx, SignedIn, { userId: user.id, sessionId, device: input.device })
      return { user, ...tokens }
    })
  }

  /** Forgot or locked PIN: the SMS proof is enough. Every device is signed out, then this one is signed in. */
  async resetPin(input: { proof: string; pin: string; device: string }) {
    const proof = await this.phone.readProof(input.proof)
    await this.phone.assertUnused(proof)
    const user = await this.appUser(proof.phone)
    const pin = await this.credentials.hash('pin', input.pin)
    return this.prisma.$transaction(async (tx) => {
      await this.phone.use(tx, proof)
      await this.credentials.save(tx, user.id, pin)
      await this.sessions.signOutOthers(tx, user.id)
      const { tokens } = await this.sessions.start(tx, user.id, input.device)
      await this.events.publish(tx, PinChanged, { userId: user.id, how: 'reset' })
      return { user, ...tokens }
    })
  }

  /** Signed in: the current PIN counts as a try, like sign-in. Other devices are signed out; this one stays. */
  async changePin(userId: string, sessionId: string, currentPin: string, newPin: string) {
    const user = await this.users.find({ id: userId })
    if (user?.role !== 'USER') throw AuthErrors.noPin()
    await this.checkPin(user.id, currentPin, 'currentPin')
    const pin = await this.credentials.hash('pin', newPin)
    await this.prisma.$transaction(async (tx) => {
      await this.credentials.save(tx, user.id, pin)
      await this.sessions.signOutOthers(tx, user.id, sessionId)
      await this.events.publish(tx, PinChanged, { userId: user.id, how: 'change' })
    })
  }

  private async checkPin(userId: string, pin: string, field: 'pin' | 'currentPin') {
    const result = await this.credentials.check(userId, 'pin', pin, PIN_MAX_TRIES)
    if (result.ok) return
    throw result.locked || result.triesLeft === 0 ? AuthErrors.pinLocked() : AuthErrors.wrongPin(result.triesLeft, field)
  }

  /** The app account for this number. Super admins use the admin sign-in. */
  private async appUser(phone: string) {
    const user = await this.users.find({ phone })
    if (!user) throw AuthErrors.notRegistered()
    if (user.role !== 'USER') throw AuthErrors.useAdminSignIn()
    return user
  }
}
