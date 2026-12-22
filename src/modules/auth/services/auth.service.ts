import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'
import { EventBus } from '../../../core/queue/event-bus.service'
import { HashingService } from '../../../core/security/hashing.service'
import { toPublicUser } from '../../users/dto/public-user'
import { UsersService } from '../../users/services/users.service'
import { PIN_MAX_TRIES } from '../constants/auth.constants'
import { AuthErrors } from '../constants/auth.errors'
import { PinChanged } from '../events/pin-changed.event'
import { SignedIn } from '../events/signed-in.event'
import { PhoneVerificationService } from './phone-verification.service'
import { SessionService } from './session.service'

/** App users: SMS code, then name and PIN to register, or the PIN to sign in. */
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly phone: PhoneVerificationService,
    private readonly sessions: SessionService,
    private readonly users: UsersService,
    private readonly hashing: HashingService,
    private readonly events: EventBus,
  ) {}

  /** Only the person holding the phone learns whether it has an account, so the app shows "create account" or "enter PIN". */
  async verifyCode(phone: string, code: string) {
    const proof = await this.phone.issueProof(await this.phone.confirm(phone, code))
    const user = await this.users.findCredentials({ phone })
    if (user?.role !== 'USER') return { ...proof, registered: Boolean(user) }
    return { ...proof, registered: true, firstName: user.name.split(' ')[0], pinLocked: user.failedSignIns >= PIN_MAX_TRIES }
  }

  async register(input: { proof: string; name: string; pin: string; device: string }) {
    const proof = await this.phone.readProof(input.proof)
    await this.phone.assertUnused(proof)
    const pinHash = await this.hashing.hash(input.pin)
    return this.prisma.$transaction(async (tx) => {
      await this.phone.use(tx, proof)
      const user = await this.users.create(tx, { phone: proof.phone, name: input.name, pinHash })
      const { tokens } = await this.sessions.start(tx, user.id, input.device)
      return { user, ...tokens }
    })
  }

  /** A wrong PIN doesn't use up the proof, so a typo doesn't cost another SMS. */
  async signIn(input: { proof: string; pin: string; device: string }) {
    const proof = await this.phone.readProof(input.proof)
    await this.phone.assertUnused(proof)
    const user = await this.appUser(proof.phone)
    await this.checkPin(user, input.pin, 'pin')
    return this.prisma.$transaction(async (tx) => {
      await this.phone.use(tx, proof)
      const { sessionId, tokens } = await this.sessions.start(tx, user.id, input.device)
      await this.events.publish(tx, SignedIn, { userId: user.id, sessionId, device: input.device })
      return { user: toPublicUser(user), ...tokens }
    })
  }

  /** Forgot or locked PIN: the SMS proof is enough. Every device is signed out, then this one is signed in. */
  async resetPin(input: { proof: string; pin: string; device: string }) {
    const proof = await this.phone.readProof(input.proof)
    await this.phone.assertUnused(proof)
    const user = await this.appUser(proof.phone)
    const pinHash = await this.hashing.hash(input.pin)
    return this.prisma.$transaction(async (tx) => {
      await this.phone.use(tx, proof)
      await this.users.setCredential(tx, user.id, { pinHash })
      await this.sessions.signOutOthers(tx, user.id)
      const { tokens } = await this.sessions.start(tx, user.id, input.device)
      await this.events.publish(tx, PinChanged, { userId: user.id, how: 'reset' })
      return { user: toPublicUser(user), ...tokens }
    })
  }

  /** Signed in: the current PIN counts as a try, like sign-in. Other devices are signed out; this one stays. */
  async changePin(userId: string, sessionId: string, currentPin: string, newPin: string) {
    const user = await this.users.findCredentials({ id: userId })
    if (user?.role !== 'USER') throw AuthErrors.noPin()
    await this.checkPin(user, currentPin, 'currentPin')
    const pinHash = await this.hashing.hash(newPin)
    await this.prisma.$transaction(async (tx) => {
      await this.users.setCredential(tx, user.id, { pinHash })
      await this.sessions.signOutOthers(tx, user.id, sessionId)
      await this.events.publish(tx, PinChanged, { userId: user.id, how: 'change' })
    })
  }

  /** Counts the try before comparing, so parallel guesses get no extra tries; the right PIN clears the count. */
  private async checkPin(user: { id: string; pinHash: string | null }, pin: string, field: 'pin' | 'currentPin') {
    const tries = await this.users.takeSignInTry(user.id, PIN_MAX_TRIES)
    if (tries === null) throw AuthErrors.pinLocked()
    if (!(await this.hashing.verify(user.pinHash, pin))) throw tries >= PIN_MAX_TRIES ? AuthErrors.pinLocked() : AuthErrors.wrongPin(PIN_MAX_TRIES - tries, field)
    await this.users.clearSignInTries(user.id)
  }

  /** The app account for this number. Super admins use the admin sign-in. */
  private async appUser(phone: string) {
    const user = await this.users.findCredentials({ phone })
    if (!user) throw AuthErrors.notRegistered()
    if (user.role !== 'USER') throw AuthErrors.useAdminSignIn()
    return user
  }
}
