import { Module } from '@nestjs/common'
import { AssistantController } from './assistant.controller'
import { AssistantService } from './orchestration/assistant.service'
import { GeminiClient } from './providers/gemini/gemini.client'

/** Meri Assistant: chat, voice transcription, note helpers and recommendations, powered by Gemini. */
@Module({
  controllers: [AssistantController],
  providers: [AssistantService, GeminiClient],
})
export class AssistantModule {}
