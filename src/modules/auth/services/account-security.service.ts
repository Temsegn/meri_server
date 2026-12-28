import { Injectable, Logger } from '@nestjs/common'
import type { AccessUser } from '../../../core/access/access'
import { MailService } from '../../../core/mail/mail.service'
import { PrismaService } from '../../../core/database/prisma.service'
import { IdentityConfirmation } from '../../../core/security/identity-confirmation'
import { UsersService } from '../../users/services/users.service'
import { AuthErrors } from '../constants/auth.errors'
import { CredentialService } from './credential.service'
import { EmailVerificationService } from './email-verification.service'

/** Signed-in security actions for every account: confirming who you are, and moving to a new email. */
@Injectable()
export class AccountSecurityService {
  private readonly logger = new Logger(AccountSecurityService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly credentials: CredentialService,
    private readonly email: EmailVerificationService,
    private readonly confirmation: IdentityConfirmation,
    private readonly mail: MailService,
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

  /** A new email: proven by an emailed code, the person by a confirm token. The old address is told. */
  async changeEmail(caller: AccessUser, input: { proof: string; confirmToken: string }) {
    await this.confirmation.assert(caller, input.confirmToken)
    const proof = await this.email.readProof(input.proof)
    await this.email.assertUnused(proof)
    const user = await this.users.find({ id: caller.userId })
    if (!user) throw AuthErrors.sessionEnded()
    if (user.email === proof.email) throw AuthErrors.sameEmail()

    const updated = await this.prisma.$transaction(async (tx) => {
      await this.email.use(tx, proof)
      return this.users.changeEmail(tx, user.id, proof.email)
    })
    await this.warnOldEmail(user.id, user.email, user.name)
    return { user: updated }
  }

  /** The change is already saved; an email that can't be queued must not undo it. */
  private async warnOldEmail(userId: string, email: string, name: string) {
    try {
      await this.mail.send({
        to: email,
        subject: 'Your Meri email was changed',
        text: `Hello ${name},\n\nYour Meri account now uses a new email address. If this wasn’t you, contact Meri support right away.`,
      })
    } catch (error) {
      this.logger.warn(`Couldn't email the old address of user ${userId}: ${error instanceof Error ? error.message : error}`)
    }
  }
}
