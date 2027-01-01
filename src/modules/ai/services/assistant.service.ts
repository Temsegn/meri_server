import { Injectable, Logger } from '@nestjs/common'
import { type GeminiAnswer, GeminiNoAnswer, GeminiRefused, type GeminiRequest } from '../../../core/gemini/gemini'
import { GeminiService } from '../../../core/gemini/gemini.service'
import { AppError } from '../../../core/http/app-error'
import { SettingsService } from '../../settings/services/settings.service'
import { ACTION_ARGUMENTS, ASSISTANT_TOOLS, DELETES, REPLY } from '../constants/actions'
import { CHAT, MAX_DATA_CHARS, NOTE, SPEECH } from '../constants/ai.constants'
import { AiErrors } from '../constants/ai.errors'
import { CHAT_SYSTEM, chatContext, confirmDeletes, isAmharic, noteSystem, takenTimes, TRANSCRIPT_SCHEMA, transcribePrompt } from '../constants/prompts'
import type { ChatDto, NoteDto } from '../dto/ai.dto'
import { AiLimitsService } from './ai-limits.service'

/** Dropped first, in this order, when there is too much app data to send. */
const LEAST_NEEDED = ['notes', 'clothes', 'contacts', 'foods', 'pastTasks', 'upcomingTasks', 'finance', 'habits', 'alarms', 'overdueTasks', 'memories', 'reviewToday', 'mealsTomorrow', 'mealsToday', 'tasksToday', 'habitsToday'] as const

/** The app data as JSON, within MAX_DATA_CHARS. What was left out is named, so Meri says so and doesn't guess. */
export function appData(context: ChatDto['context']) {
  const kept: Record<string, unknown> = { ...context }
  const leftOut: string[] = []
  const json = () => JSON.stringify(leftOut.length ? { ...kept, tooMuchToSend: leftOut } : kept)
  for (const key of LEAST_NEEDED) {
    if (json().length <= MAX_DATA_CHARS) break
    if (kept[key] === undefined) continue
    delete kept[key]
    leftOut.push(key)
  }
  const data = json()
  return data.length <= MAX_DATA_CHARS ? data : '{}'
}

/**
 * The assistant, by Google Gemini. It answers and names actions; the phone runs them on the user's own data, which
 * this server doesn't change. Nothing said is stored or logged.
 */
@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name)

  constructor(
    private readonly gemini: GeminiService,
    private readonly limits: AiLimitsService,
    private readonly settings: SettingsService,
  ) {}

  async usage(userId: string) {
    const [allowance, enabled] = await Promise.all([this.limits.allowance(userId), this.enabled()])
    return { enabled, ...allowance }
  }

  async chat(userId: string, { messages, context, today, now, language, voice }: ChatDto) {
    const answer = await this.ask(userId, 'ask', {
      system: CHAT_SYSTEM,
      contents: [
        { role: 'user', parts: [{ text: chatContext({ today, now, language, voice, data: appData(context), lastMessage: messages.at(-1)?.text ?? '', taken: takenTimes(today, context) }) }] },
        ...messages.map(({ role, text }) => ({ role: role === 'user' ? ('user' as const) : ('model' as const), parts: [{ text }] })),
      ],
      tools: ASSISTANT_TOOLS,
      ...CHAT,
    })
    const said = answer.calls.find((call) => call.name === REPLY)?.args.text
    const actions = answer.calls.flatMap(({ name, args }) => {
      const allowed = ACTION_ARGUMENTS.get(name)
      return allowed ? [{ name, args: Object.fromEntries(Object.entries(args).filter(([key]) => allowed.has(key))) }] : []
    })
    const left = await this.limits.allowance(userId)
    // The model is told to ask before deleting several things, but doesn't always: then nothing is done until the user
    // has answered a question.
    const deletes = actions.filter((action) => DELETES.has(action.name)).length
    const justAsked = /[?፧]\s*$/.test(messages.at(-2)?.text ?? '')
    if (deletes > 1 && !justAsked) return { reply: confirmDeletes(deletes, isAmharic(messages.at(-1)?.text ?? '')), actions: [], usage: left }
    return { // The model sometimes writes a line break as the two characters \n.
      reply: (typeof said === 'string' ? said : answer.text).replaceAll('\\n', '\n').trim(), actions, usage: left }
  }

  async transcribe(userId: string, audio: Buffer, phrases: string[]) {
    const { text } = await this.ask(userId, 'transcription', {
      system: transcribePrompt(phrases),
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/m4a', data: audio.toString('base64') } }] }],
      jsonSchema: TRANSCRIPT_SCHEMA,
      ...SPEECH,
    })
    try {
      const heard = (JSON.parse(text) as { text?: unknown }).text
      return { text: typeof heard === 'string' ? heard.trim() : '' }
    } catch {
      throw AiErrors.noAnswer()
    }
  }

  async note(userId: string, { action, title, content, question }: NoteDto) {
    const { text } = await this.ask(
      userId,
      'ask',
      {
        system: noteSystem(action),
        contents: [{ role: 'user', parts: [{ text: `Title: ${title}\n\nNote:\n${content}${action === 'ask' ? `\n\nQuestion: ${question}` : ''}` }] }],
        ...NOTE,
      },
      AiErrors.noteTooLong,
    )
    return { text, usage: await this.limits.allowance(userId) }
  }

  private async enabled() {
    return Boolean(this.gemini.client) && (await this.settings.current()).aiEnabled
  }

  /** One request within the user's limit. An answer that was cut off is never passed on: half a note could replace a whole one. */
  private async ask(userId: string, kind: 'ask' | 'transcription', request: GeminiRequest, cutOff = AiErrors.noAnswer): Promise<GeminiAnswer> {
    const { client } = this.gemini
    if (!client || !(await this.enabled())) throw AiErrors.unavailable()
    return this.limits.use(userId, kind, async () => {
      try {
        const answer = await client.generate(request)
        if (!answer.complete) throw cutOff()
        return answer
      } catch (error) {
        if (error instanceof AppError) throw error
        // The client's errors hold only a status, never the key or what was said.
        this.logger.warn(error instanceof Error ? error.message : 'Gemini failed.')
        if (error instanceof GeminiRefused) throw AiErrors.unavailable()
        throw error instanceof GeminiNoAnswer ? AiErrors.noAnswer() : AiErrors.busy()
      }
    })
  }
}
