import { Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { type AccessUser, CurrentUser } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { type ClaimInviteDto, claimInviteSchema } from '../dto/rewards.dto'
import { SettingsService } from '../../settings/services/settings.service'
import { InvitationsService } from '../services/invitations.service'

/** Inviting friends to Meri. A code to share is for Premium users; anyone new can enter one. */
@ApiTags('App: Rewards')
@ApiBearerAuth()
@Controller('rewards')
export class RewardsController {
  constructor(
    private readonly invitations: InvitationsService,
    private readonly settings: SettingsService,
  ) {}

  /** What super admins have on now, so the app shows only that. Free users see it too. */
  @Get('ways')
  async ways() {
    const { adsEnabled, youtubeEnabled, invitesEnabled, withdrawalsEnabled } = await this.settings.current()
    return { ads: adsEnabled, youtube: youtubeEnabled, invites: invitesEnabled, withdrawals: withdrawalsEnabled }
  }

  @Get('invite')
  invite(@CurrentUser() user: AccessUser) {
    return this.invitations.invite(user.userId)
  }

  /** 204: saved. The inviter is rewarded when this user first buys Premium. */
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('invitation')
  claim(@CurrentUser() user: AccessUser, @ZodBody(claimInviteSchema) body: ClaimInviteDto) {
    return this.invitations.claim(user.userId, body.code)
  }
}
