import { Controller, Get, Param, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { idSchema } from '../../../common/validation/id'
import { type AccessUser, CurrentUser } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { type WithdrawDto, withdrawSchema } from '../dto/wallet.dto'
import { WalletService } from '../services/wallet.service'
import { WithdrawalsService } from '../services/withdrawals.service'

/** The signed-in user’s ETB balance, what made it, and taking it out. */
@ApiTags('App: Wallet')
@ApiBearerAuth()
@Controller('wallet')
export class WalletController {
  constructor(
    private readonly wallet: WalletService,
    private readonly withdrawals: WithdrawalsService,
  ) {}

  @Get()
  summary(@CurrentUser() user: AccessUser) {
    return this.wallet.summary(user.userId)
  }

  /** Where money can be sent: banks and mobile money (telebirr, M-Pesa, CBE Birr), with each account number's length. */
  @Get('banks')
  banks() {
    return this.withdrawals.banks()
  }

  @Get('withdrawals')
  listWithdrawals(@CurrentUser() user: AccessUser) {
    return this.withdrawals.list(user.userId)
  }

  /** One withdrawal, for the app's "Sending…" screen: processing, paid or failed. */
  @Get('withdrawals/:id')
  oneWithdrawal(@CurrentUser() user: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string) {
    return this.withdrawals.one(user.userId, id)
  }

  /** 201: the money is held and sent shortly; needs a confirm token from POST /auth/confirm. */
  @Post('withdrawals')
  withdraw(@CurrentUser() user: AccessUser, @ZodBody(withdrawSchema) body: WithdrawDto) {
    return this.withdrawals.request(user, body)
  }
}
