import { Controller, Get, Header, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger'
import { type AccessUser, CurrentUser, Public } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodQuery } from '../../../core/http/zod-query'
import { type StartYoutubeDto, startYoutubeSchema, type YoutubeCallbackDto, youtubeCallbackSchema } from '../dto/rewards.dto'
import { type CallbackPage, YoutubeService } from '../services/youtube.service'

/** A small page for the browser after Google; it holds only fixed text, never anything from the request. */
const html = ({ ok, title, message }: CallbackPage) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Meri</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3f8f4;font-family:system-ui,sans-serif;color:#17423b}
main{max-width:340px;margin:24px;padding:28px;background:#fff;border:1px solid #dbe9df;border-radius:8px;text-align:center}
b{display:block;font-size:40px;color:${ok ? '#2f8f5b' : '#c0583c'}}h1{font-size:20px;margin:12px 0 8px}p{margin:0;color:#4f6f68;line-height:1.5}</style>
</head><body><main><b>${ok ? '✓' : '!'}</b><h1>${title}</h1><p>${message}</p></main></body></html>`

/** Earning by following the Meri YouTube channel, checked with Google. Premium only. */
@ApiTags('App: Rewards')
@Controller('rewards/youtube')
export class YoutubeController {
  constructor(private readonly youtube: YoutubeService) {}

  @ApiBearerAuth()
  @Get()
  status(@CurrentUser() user: AccessUser) {
    return this.youtube.status(user.userId)
  }

  /** 201: Google's sign-in page, to open in the browser. Google then returns the user to the callback. */
  @ApiBearerAuth()
  @Post('start')
  start(@CurrentUser() user: AccessUser, @ZodBody(startYoutubeSchema) body: StartYoutubeDto) {
    return this.youtube.start(user.userId, body.email)
  }

  @ApiExcludeEndpoint()
  @Public()
  @Get('callback')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  async callback(@ZodQuery(youtubeCallbackSchema) query: YoutubeCallbackDto) {
    return html(await this.youtube.callback(query))
  }
}
