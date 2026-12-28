import { Controller, Get, HttpCode, HttpStatus, Req } from '@nestjs/common'
import { ApiBearerAuth, ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger'
import type { Request } from 'express'
import { type AccessUser, CurrentUser, Public } from '../../../core/access/access'
import { RewardsErrors } from '../constants/rewards.errors'
import { AdRewardsService } from '../services/ad-rewards.service'

/** Points for watching rewarded ads. Premium only; AdMob, not the app, reports each ad. */
@ApiTags('App: Rewards')
@Controller('rewards/ads')
export class AdsController {
  constructor(private readonly ads: AdRewardsService) {}

  @ApiBearerAuth()
  @Get()
  summary(@CurrentUser() user: AccessUser) {
    return this.ads.summary(user.userId)
  }

  /** AdMob server-side verification. A call without a signature is AdMob testing the URL: 200, nothing added. */
  @ApiExcludeEndpoint()
  @Public()
  @HttpCode(HttpStatus.OK)
  @Get('ssv')
  async ssv(@Req() req: Request) {
    const query = req.originalUrl.split('?')[1] ?? ''
    if (!query.includes('signature=')) return { ok: true }
    if (!(await this.ads.reward(query))) throw RewardsErrors.badAdSignature()
    return { ok: true }
  }
}
