import { HttpStatus, Injectable } from '@nestjs/common'
import { PrismaService } from '../../../core/database/prisma.service'
import { AppError } from '../../../core/http/app-error'
import { EventBus } from '../../../core/queue/event-bus.service'
import { HashingService } from '../../../core/security/hashing.service'
import { UsersService } from '../../users/services/users.service'
import { PIN_MAX_TRIES } from '../constants/auth.constants'
import { SignedIn } from '../events/signed-in.event'
import { PhoneVerificationService } from './phone-verification.service'
import { SessionService } from './session.service'

const pinLocked = () =>
  new AppError(HttpStatus.FORBIDDEN, 'PIN_LOCKED', 'Your PIN is locked after too many wrong tries. Reset it with a code sent to your phone.')

/** Phone sign-up and sign-in for app users: SMS code, then name and PIN, or PIN. */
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
    const proof = await this.phone.verifyCode(phone, code)
    const user = await this.users.findByPhone(phone)
    return {
      ...proof,
      registered: Boolean(user),
      ...(user ? { firstName: user.name.split(' ')[0], pinLocked: user.pinFailures >= PIN_MAX_TRIES } : {}),
    }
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
    const user = await this.users.findByPhone(proof.phone)
    if (!user) throw new AppError(HttpStatus.NOT_FOUND, 'NOT_REGISTERED', 'No account uses this number yet.')
    if (user.role !== 'USER') throw new AppError(HttpStatus.FORBIDDEN, 'USE_ADMIN_SIGN_IN', 'Admins sign in on the admin site.')

    const tries = await this.users.takePinTry(user.id, PIN_MAX_TRIES)
    if (tries === null) throw pinLocked()
    if (!(await this.hashing.verify(user.pinHash, input.pin))) {
      if (tries >= PIN_MAX_TRIES) throw pinLocked()
      const left = PIN_MAX_TRIES - tries
      throw new AppError(HttpStatus.UNAUTHORIZED, 'WRONG_PIN', `Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left.`, { pin: 'Wrong PIN.' })
    }
    await this.users.clearPinTries(user.id)

    return this.prisma.$transaction(async (tx) => {
      await this.phone.use(tx, proof)
      const { sessionId, tokens } = await this.sessions.start(tx, user.id, input.device)
      await this.events.publish(tx, SignedIn, { userId: user.id, sessionId, device: input.device })
      return { user: { id: user.id, name: user.name, phone: user.phone, role: user.role }, ...tokens }
    })
  }
}
