import { Controller, Get } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { type AccessUser, CurrentUser } from '../../../core/access/access'
import { WalletService } from '../services/wallet.service'

/** The signed-in user’s ETB balance and what made it. */
@ApiTags('App: wallet')
@ApiBearerAuth()
@Controller('wallet')
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  @Get()
  summary(@CurrentUser() user: AccessUser) {
    return this.wallet.summary(user.userId)
  }
}
