import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common'
import { CurrentUser, type AuthUser } from '../../../common/decorators/auth.decorators'
import { NotificationsService } from './notifications.service'

/** The signed-in user's notifications (subscription updates and messages from the team). */
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.notifications.listForUser(user.userId)
  }

  @HttpCode(204)
  @Post('read-all')
  async readAll(@CurrentUser() user: AuthUser) {
    await this.notifications.markRead(user.userId)
  }

  @HttpCode(204)
  @Post(':id/read')
  async readOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.notifications.markRead(user.userId, id)
  }
}
