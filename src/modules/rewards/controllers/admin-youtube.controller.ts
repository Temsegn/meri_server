import { Controller, Get, HttpCode, HttpStatus, Param, Post, Put } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { type AccessUser, CurrentUser, SuperAdmin } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { type AddChannelDto, addChannelSchema, channelIdSchema, type OrderChannelsDto, orderChannelsSchema, type SaveChannelDto, saveChannelSchema } from '../dto/rewards.dto'
import { YoutubeChannelsService } from '../services/youtube-channels.service'

/** Super admins: the YouTube channels users follow to earn. Every change is audited. */
@ApiTags('Admin: YouTube channels')
@ApiBearerAuth()
@SuperAdmin()
@Controller('admin/youtube-channels')
export class AdminYoutubeController {
  constructor(private readonly channels: YoutubeChannelsService) {}

  @Get()
  list() {
    return this.channels.list()
  }

  /** 201: the channel, found on YouTube by its handle or link, last in the app's order. */
  @Post()
  add(@CurrentUser() admin: AccessUser, @ZodBody(addChannelSchema) body: AddChannelDto) {
    return this.channels.add(admin, body)
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Put('order')
  reorder(@CurrentUser() admin: AccessUser, @ZodBody(orderChannelsSchema) body: OrderChannelsDto) {
    return this.channels.reorder(admin, body.ids)
  }

  @Put(':id')
  save(@CurrentUser() admin: AccessUser, @Param('id', new ZodPipe(channelIdSchema)) id: string, @ZodBody(saveChannelSchema) body: SaveChannelDto) {
    return this.channels.save(admin, id, body)
  }

  /** Who was verified: the user, the email they used and when. */
  @Get(':id/subscribers')
  subscribers(@Param('id', new ZodPipe(channelIdSchema)) id: string) {
    return this.channels.subscribers(id)
  }
}
