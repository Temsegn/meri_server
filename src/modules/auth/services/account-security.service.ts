import { Injectable, Logger } from '@nestjs/common'
import type { AccessUser } from '../../../core/access/access'
import { PrismaService } from '../../../core/database/prisma.service'
import { IdentityConfirmation } from '../../../core/security/identity-confirmation'
import { SmsService } from '../../../core/sms/sms.service'
import { UsersService } from '../../users/services/users.service'
import { AuthErrors } from '../constants/auth.errors'
import { CredentialService } from './credential.service'
import { PhoneVerificationService } from './phone-verification.service'

/** Signed-in security actions for every account: confirming who you are, and moving to a new phone number. */
@Injectable()
export class AccountSecurityService {
  private readonly logger = new Logger(AccountSecurityService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly credentials: CredentialService,
    private readonly phone: PhoneVerificationService,
    private readonly confirmation: IdentityConfirmation,
    private readonly sms: SmsService,
  ) {}

  /** The PIN (app users) or password (super admins), checked and counted like at sign-in; then a 5-minute confirm token. */
  async confirm(caller: AccessUser, input: { pin?: string; password?: string }) {
    if (caller.role === 'USER') {
      if (!input.pin) throw AuthErrors.secretRequired('pin')
      await this.credentials.assertPin(caller.userId, input.pin, 'pin', true)
    } else {
      if (!input.password) throw AuthErrors.secretRequired('password')
      await this.credentials.assertPassword(caller.userId, input.password, 'password')
    }
    return this.confirmation.issue(caller)
  }

  /** A new SIM: the new number is proven by an SMS code, the person by a confirm token. The old number is told. */
  async changePhone(caller: AccessUser, input: { proof: string; confirmToken: string }) {
    await this.confirmation.assert(caller, input.confirmToken)
    const proof = await this.phone.readProof(input.proof)
    await this.phone.assertUnused(proof)
    const user = await this.users.find({ id: caller.userId })
    if (!user) throw AuthErrors.sessionEnded()
    if (user.phone === proof.phone) throw AuthErrors.samePhone()

    const updated = await this.prisma.$transaction(async (tx) => {
      await this.phone.use(tx, proof)
      return this.users.changePhone(tx, user.id, proof.phone)
    })
    await this.warnOldNumber(user.id, user.phone)
    return { user: updated }
  }

  /** The change is already saved; a text that can't be sent (an old SIM may be gone) must not undo it. */
  private async warnOldNumber(userId: string, phone: string) {
    try {
      await this.sms.send({ phone, text: 'Your Meri account now uses a new phone number. If this wasn’t you, contact Meri support right away.' })
    } catch (error) {
      this.logger.warn(`Couldn't text the old number of user ${userId}: ${error instanceof Error ? error.message : error}`)
    }
  }
}
