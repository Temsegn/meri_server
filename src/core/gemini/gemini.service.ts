import { Injectable } from '@nestjs/common'
import { env } from '../config/env'
import { type GeminiClient, geminiClient } from './gemini'

/** Gemini for the assistant: on only when GEMINI_API_KEY is set. */
@Injectable()
export class GeminiService {
  readonly client: GeminiClient | undefined = env.GEMINI_API_KEY ? geminiClient({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL }) : undefined
}
