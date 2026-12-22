import { Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Put } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { idSchema } from '../../../common/validation/id'
import { type AccessUser, CurrentUser } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { ZodQuery } from '../../../core/http/zod-query'
import {
  type ListNotificationsQuery,
  listNotificationsQuery,
  type RegisterDeviceDto,
  registerDeviceSchema,
  type UpdateSettingsDto,
  updateSettingsSchema,
} from '../dto/notifications.dto'
import { NotificationsService } from '../services/notifications.service'

/** The signed-in user's notifications, and this device's push registration. */
@ApiTags('App: notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @HttpCode(HttpStatus.NO_CONTENT)
  @Put('device')
  registerDevice(@CurrentUser() user: AccessUser, @ZodBody(registerDeviceSchema) body: RegisterDeviceDto) {
    return this.notifications.registerDevice(user, body)
  }

  @Get('settings')
  getSettings(@CurrentUser() user: AccessUser) {
    return this.notifications.getSettings(user.userId)
  }

  @Patch('settings')
  updateSettings(@CurrentUser() user: AccessUser, @ZodBody(updateSettingsSchema) body: UpdateSettingsDto) {
    return this.notifications.updateSettings(user.userId, body)
  }

  @Get()
  list(@CurrentUser() user: AccessUser, @ZodQuery(listNotificationsQuery) query: ListNotificationsQuery) {
    return this.notifications.list(user.userId, query.cursor)
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('read-all')
  markAllRead(@CurrentUser() user: AccessUser) {
    return this.notifications.markAllRead(user.userId)
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Post(':id/read')
  markRead(@CurrentUser() user: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string) {
    return this.notifications.markRead(user.userId, id)
  }
}
