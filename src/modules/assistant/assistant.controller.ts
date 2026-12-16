import { Body, Controller, Get, HttpCode, HttpStatus, Post, UploadedFile, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { Throttle } from '@nestjs/throttler'
import { memoryStorage } from 'multer'
import { fail } from '../../common/utils/errors'
import { z } from 'zod'
import { ZodPipe } from '../../common/pipes/zod.pipe'
import { AssistantService } from './orchestration/assistant.service'

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const hm = z.string().regex(/^\d{2}:\d{2}$/)
const context = z.record(z.unknown())
const chatSchema = z.object({
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().min(1).max(4000) })).min(1).max(40),
  context,
  today: day,
  now: hm,
  language: z.string().max(5).optional(),
  voice: z.boolean().optional(),
})
const noteSchema = z.object({
  action: z.enum(['summarize', 'improve', 'continue', 'checklist', 'title', 'ask']),
  title: z.string().max(300).default(''),
  content: z.string().min(1, 'The note is empty.').max(40_000),
  question: z.string().max(1000).optional(),
  language: z.string().max(5).optional(),
})
const recSchema = z.object({ context, today: day, now: hm, language: z.string().max(5).optional() })
const transcribeSchema = z.object({ phrases: z.string().max(4000).optional() })
/** About 2 minutes of compressed speech; utterances are usually a few seconds. */
const MAX_AUDIO_BYTES = 5 * 1024 * 1024
const AUDIO_TYPES = new Set(['audio/mp4', 'audio/m4a', 'audio/aac', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm', 'audio/mpeg', 'audio/flac'])

/** Meri Assistant (Gemini). Always online; the app's data itself stays offline-first. */
@Controller('assistant')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Get('status')
  status() {
    return { enabled: this.assistant.enabled, model: this.assistant.model }
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @Post('chat')
  chat(@Body(new ZodPipe(chatSchema)) body: z.infer<typeof chatSchema>) {
    return this.assistant.chat(body)
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @Post('notes')
  note(@Body(new ZodPipe(noteSchema)) body: z.infer<typeof noteSchema>) {
    return this.assistant.note(body)
  }

  /** Voice chat: one recorded utterance → its words, in Amharic, English or both (multipart field "audio"). */
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  @HttpCode(200)
  @Post('transcribe')
  @UseInterceptors(FileInterceptor('audio', { storage: memoryStorage(), limits: { fileSize: MAX_AUDIO_BYTES, files: 1 } }))
  transcribe(@UploadedFile() audio: Express.Multer.File | undefined, @Body(new ZodPipe(transcribeSchema)) body: z.infer<typeof transcribeSchema>) {
    if (!audio?.buffer?.length) fail(HttpStatus.BAD_REQUEST, 'NO_AUDIO', 'No recording was received.')
    const mimeType = (audio!.mimetype || '').split(';')[0].toLowerCase()
    const type = AUDIO_TYPES.has(mimeType) ? (mimeType === 'audio/m4a' || mimeType === 'audio/x-m4a' ? 'audio/mp4' : mimeType) : 'audio/mp4'
    const phrases = (body.phrases ?? '').split('\n').map((p) => p.trim()).filter(Boolean)
    return this.assistant.transcribe({ audio: audio!.buffer, mimeType: type, phrases })
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('recommendations')
  recommendations(@Body(new ZodPipe(recSchema)) body: z.infer<typeof recSchema>) {
    return this.assistant.recommendations(body)
  }
}
