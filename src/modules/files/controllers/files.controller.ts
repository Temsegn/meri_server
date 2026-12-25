import { Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { idSchema } from '../../../common/validation/id'
import { type AccessUser, CurrentUser } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { ZodQuery } from '../../../core/http/zod-query'
import { sinceQuery } from '../../../core/sync/sync'
import { type PushChangesDto, pushChangesSchema, type StartUploadDto, startUploadSchema } from '../dto/files.dto'
import { FilesService } from '../services/files.service'

/** The signed-in user’s files: uploaded and downloaded with signed links, listed and synced through the server. */
@ApiTags('App: files')
@ApiBearerAuth()
@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Get('changes')
  pull(@CurrentUser() user: AccessUser, @ZodQuery(sinceQuery) query: { since: number }) {
    return this.files.pull(user.userId, query.since)
  }

  /** 204: saved; pull next to get the result of every change, including other phones'. */
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('changes')
  push(@CurrentUser() user: AccessUser, @ZodBody(pushChangesSchema) body: PushChangesDto) {
    return this.files.push(user.userId, body)
  }

  /** Step 1: reserve room and get a link; then PUT the bytes to it with the same content-type. */
  @Post('uploads')
  startUpload(@CurrentUser() user: AccessUser, @ZodBody(startUploadSchema) body: StartUploadDto) {
    return this.files.startUpload(user.userId, body)
  }

  /** Step 2: after the PUT, so the file counts and reaches the other phones. */
  @HttpCode(HttpStatus.OK)
  @Post(':id/complete')
  complete(@CurrentUser() user: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string) {
    return this.files.complete(user.userId, id)
  }

  @Get(':id/download')
  download(@CurrentUser() user: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string) {
    return this.files.downloadLink(user.userId, id)
  }
}
