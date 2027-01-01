import { Body, Controller, Get, HttpCode, HttpStatus, Post, UploadedFile, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger'
import { type AccessUser, CurrentUser } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { MAX_AUDIO_BYTES } from '../constants/ai.constants'
import { AiErrors } from '../constants/ai.errors'
import { type ChatDto, chatSchema, type NoteDto, noteSchema, phrasesSchema } from '../dto/ai.dto'
import { AssistantService } from '../services/assistant.service'

/** An M4A file starts with its size (4 bytes), then "ftyp". */
const isM4a = (audio: Buffer) => audio.subarray(4, 8).toString('latin1') === 'ftyp'

/** Meri Assistant. Free users have a few questions in total, Premium users some every day. */
@ApiTags('App: Assistant')
@ApiBearerAuth()
@Controller('assistant')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Get('usage')
  usage(@CurrentUser() user: AccessUser) {
    return this.assistant.usage(user.userId)
  }

  /** The reply, and what the phone should do. Counts as one question. */
  @HttpCode(HttpStatus.OK)
  @Post('chat')
  chat(@CurrentUser() user: AccessUser, @ZodBody(chatSchema) body: ChatDto) {
    return this.assistant.chat(user.userId, body)
  }

  /** Writes down a recording in Amharic, English or both; '' if nothing clear was said. Not counted as a question. */
  @HttpCode(HttpStatus.OK)
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['audio'], properties: { audio: { type: 'string', format: 'binary' }, phrases: { type: 'string' } } } })
  @UseInterceptors(FileInterceptor('audio', { limits: { fileSize: MAX_AUDIO_BYTES, files: 1, fields: 5, fieldSize: 20_000 } }))
  @Post('transcribe')
  transcribe(@CurrentUser() user: AccessUser, @UploadedFile() audio: { buffer: Buffer } | undefined, @Body('phrases') phrases: unknown) {
    if (!audio || !isM4a(audio.buffer)) throw AiErrors.badAudio()
    return this.assistant.transcribe(user.userId, audio.buffer, phrasesSchema.parse(phrases))
  }

  /** Help with one note. Counts as one question. */
  @HttpCode(HttpStatus.OK)
  @Post('notes')
  note(@CurrentUser() user: AccessUser, @ZodBody(noteSchema) body: NoteDto) {
    return this.assistant.note(user.userId, body)
  }
}
