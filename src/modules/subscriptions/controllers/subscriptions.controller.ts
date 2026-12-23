import { Controller, Get } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { type AccessUser, CurrentUser, Public } from '../../../core/access/access'
import { SubscriptionsService } from '../services/subscriptions.service'

/** Meri Premium: the plans, and the signed-in user's status. */
@ApiTags('App: Premium')
@Controller('subscriptions')
export class SubscriptionsController {
  constructor(private readonly subscriptions: SubscriptionsService) {}

  /** Public: the app shows prices before sign-in. */
  @Public()
  @Get('plans')
  plans() {
    return this.subscriptions.plans()
  }

  @ApiBearerAuth()
  @Get('me')
  status(@CurrentUser() user: AccessUser) {
    return this.subscriptions.status(user.userId)
  }
}
