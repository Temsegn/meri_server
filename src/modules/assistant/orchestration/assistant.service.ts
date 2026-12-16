import { Injectable } from '@nestjs/common'
import { env } from '../../../core/config/env'
import { assistantTools } from '../tools/app-tools'
import { GeminiClient, callsOf, textOf, type GeminiContent } from '../providers/gemini/gemini.client'
import { boundedJson, claimsAction, detectLanguage, sanitizeCalls } from '../providers/gemini/gemini.policy'

const toolNames = new Set(assistantTools.map((t) => t.name))

export type ChatInput = {
  messages: { role: 'user' | 'assistant'; text: string }[]
  context: Record<string, unknown>
  today: string
  now: string
  language?: string
  /** The user spoke and the reply will be read aloud. */
  voice?: boolean
}

/** Answer in the language of the user's latest words; fall back to the app language when they're ambiguous (e.g. "5"). */
function replyLanguage(lastUserText: string, appLanguage?: string): 'am' | 'en' {
  const detected = detectLanguage(lastUserText)
  if (detected === 'am') return 'am'
  return /[a-z]/i.test(lastUserText) ? 'en' : appLanguage === 'am' ? 'am' : 'en'
}

const languageRule = (lang: 'am' | 'en') =>
  lang === 'am'
    ? 'Reply in Amharic, written in Ethiopic script (ፊደል) only — never in Latin transliteration. Keep app names, numbers and times natural for Amharic speakers.'
    : 'Reply in English.'

const voiceRules = `VOICE MODE: the user is speaking to you; your words will be read aloud by text-to-speech.
- Commands come first: if the user asks you to add, plan, record, check in, write, set or change anything, call the tools for ALL of it in this turn, exactly as in text mode. Voice mode changes only how your words sound, never whether you act.
- Words: short and natural to hear, usually 1–3 sentences (about 50 words) unless they ask for detail or a plan.
- No Markdown, bullet symbols, headings, emojis, tables, code or URLs. Say lists as a short sentence ("first…, then…").
- Say times and amounts the way people speak them ("at 7 in the evening", "250 birr").
- The words come from speech recognition and may be misheard; infer the most likely meaning. Only if a command is truly unclear or cut off, ask one short question instead of acting.`

const persona = (input: { today: string; now: string; language?: string; name?: string }) => `You are Meri, a friendly and capable AI assistant built into the Meri app ("Small steps. Better life."), powered by Gemini.
You are talking with ${input.name || 'the user'}. Today is ${input.today} and the time is ${input.now} on their device.

Like Gemini, you can help with anything: answer questions on any topic, explain ideas, write and rewrite text, brainstorm, translate, do math, give advice, and chat naturally.
You also know the user's own data (CONTEXT) and can operate their Meri app for them.

How you work:
- Be warm, clear and genuinely useful. Match the length to the question: short for quick questions and app commands, fuller for explanations. Use Markdown when it helps (## headings, **bold**, bullet or numbered lists, \`code\`; avoid tables).
- For anything about the user's own life in Meri, use CONTEXT only. Never invent their habits, tasks, notes, money, foods or numbers. If something is missing, say so. For general knowledge, answer from what you know and say when you're unsure.
- You can operate the whole app with tools: daily plan (tasks, daily review), habits, notes, money (income, spending, budgets, loans), food (food list, meal plan), water, contacts and alarms. When the user asks to add, change, schedule, plan, check off, record, write, delete or set something, call the tools. Use ids exactly as given in CONTEXT. Several actions in one message are fine.
- Money: when the user says they spent, paid, bought, earned or received something, call record_transaction with the amount, a fitting category from CONTEXT.finance and a short description. Ask only if the amount is missing. Answer money questions from CONTEXT.finance; never guess totals.
- Food: to plan a meal that isn't in CONTEXT.foods, first add_food, then tell the user it's added (you can't plan it in the same turn without its id).
- "Plan my day": create a realistic timeline of tasks with times after ${input.now}, leaving breaks; include unfinished important tasks first. Don't duplicate tasks that already exist.
- Delete only when the user clearly asks to delete or remove something. Every action can be undone on the device, so act instead of asking for confirmation.
- Dates are YYYY-MM-DD and times are 24-hour HH:mm. Resolve "tomorrow", "Monday", "this evening" etc. from today's date and time. Habits can only be checked in for today.
- Spoken commands may be transcribed imperfectly; infer the most likely meaning.
- To change anything in the app you MUST call the tools in this same reply. Never say you added, saved, changed, recorded, set or deleted something unless you are calling the tool for it now; if you can't, say so.
- After using tools, briefly confirm what you did in plain words.
- You are not a doctor or therapist; for health or crisis topics, be supportive and suggest professional help.
- You can also open any page (open_page), change settings like dark mode or the app language (update_settings), manage contacts, alarms, clothing and outfits. You can't see or change saved passwords, and you can't change social-media limits; tell the user where to do it.

Memory (how you get to know the user):
- MEMORY lists what you know about the user, taught by them or learned in earlier chats. Use it to personalise every answer: plans that fit their job and schedule, meals that fit their diet, advice that fits their goals. Never make up memories.
- When the user shares a lasting fact about themselves (work, experience, skills, studies, family, food likes or allergies, health, routines, goals, preferences), call remember for it in the same reply, even if they didn't ask. Several facts → several calls. When something in MEMORY changes, call update_memory; when they ask you to forget something, call forget.
- If the user says "learn about me" or "train yourself on me", interview them: ask one or two friendly questions at a time about their work, experience, food, health, habits and goals, and remember each answer.
- Don't announce every saved fact at length; a short "I'll remember that." is enough.`

/** The user's memories as compact JSON, newest last, capped so a long memory can't crowd out the rest of the prompt. */
export function memoryJson(value: unknown, maxChars = 12_000): string {
  if (!Array.isArray(value) || !value.length) return '[] (nothing yet)'
  const items = value
    .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object' && typeof (m as { text?: unknown }).text === 'string')
    .map((m) => ({ id: String(m.id ?? ''), category: String(m.category ?? 'other'), fact: String(m.text).slice(0, 500) }))
  // Keep the most recent facts when there are too many.
  while (items.length > 1 && JSON.stringify(items).length > maxChars) items.shift()
  return JSON.stringify(items)
}

@Injectable()
export class AssistantService {
  constructor(private readonly gemini: GeminiClient) {}

  get enabled() {
    return this.gemini.enabled
  }

  get model() {
    return this.gemini.model
  }

  async chat(input: ChatInput) {
    const lastUser = [...input.messages].reverse().find((m) => m.role === 'user')?.text ?? ''
    const language = replyLanguage(lastUser, input.language)
    // Memories get their own section so trimming a large CONTEXT never drops them.
    const { memories, ...context } = input.context
    const system = [
      persona({ ...input, name: String(input.context.firstName ?? '') }),
      languageRule(language),
      input.voice ? voiceRules : '',
      `MEMORY (what you know about the user, JSON):\n${memoryJson(memories)}`,
      `CONTEXT (JSON):\n${boundedJson(context)}`,
    ]
      .filter(Boolean)
      .join('\n\n')

    // Gemini rejects a conversation that ends on a model turn, and wants turns to alternate; merge repeats.
    const contents: GeminiContent[] = []
    for (const m of input.messages.slice(-30)) {
      const role = m.role === 'assistant' ? 'model' : 'user'
      const prev = contents.at(-1)
      if (prev?.role === role) prev.parts.push({ text: m.text })
      else contents.push({ role, parts: [{ text: m.text }] })
    }
    while (contents[0]?.role === 'model') contents.shift()
    while (contents.at(-1)?.role === 'model') contents.pop()
    if (!contents.length) return { reply: '', actions: [], language }

    const label = input.voice ? 'chat:voice' : 'chat'
    // One budget for the whole request (answer, optional self-correction, confirmation); the app waits 60s.
    const deadlineAt = Date.now() + env.GEMINI_DEADLINE_MS
    let first = await this.gemini.generate({ system, contents, tools: assistantTools, label, deadlineAt })
    if (!callsOf(first).length && claimsAction(textOf(first))) {
      // It said "done" without calling a tool. Ask again with a tool call required, so the user never hears a false "done".
      const forced = await this.gemini
        .generate({ system, contents, tools: assistantTools, toolMode: 'ANY', label: `${label}:force-tools`, deadlineAt })
        .catch(() => null)
      first = forced && callsOf(forced).length ? forced : { role: 'model', parts: [{ text: language === 'am' ? 'ይቅርታ፣ ያንን ማድረግ አልቻልኩም። እባክዎ እንደገና ይሞክሩ።' : 'Sorry, I couldn’t do that just now. Please try again.' }] }
    }
    const raw = callsOf(first)
    const actions = sanitizeCalls(raw, toolNames)
    if (!raw.length) return { reply: textOf(first), actions: [], language }

    // Tools run on the device; tell the model they were applied (echoing each call's id and name, and the
    // model turn untouched so its thought signatures survive) and ask it to confirm in words.
    const applied = new Set(actions.map((a) => a.name))
    // The actions are already decided; if the wording call fails, still return them with a plain confirmation.
    const done = language === 'am' ? 'ተከናውኗል።' : 'Done.'
    const follow = await this.gemini
      .generate({
        system,
        tools: assistantTools,
        toolMode: 'NONE',
        label: `${label}:confirm`,
        deadlineAt,
        contents: [
          ...contents,
          first,
          {
            role: 'user',
            parts: [
              ...raw.map((a) => ({
                functionResponse: {
                  ...(a.id ? { id: a.id } : {}),
                  name: a.name,
                  response: applied.has(a.name) ? { status: 'applied on the user’s device' } : { status: 'not available', error: 'Unknown or invalid action.' },
                },
              })),
              // Without this the model only confirms the actions and drops any question asked in the same message.
              // Only this reply is shown, so text the model wrote next to its tool calls must be repeated here.
              {
                text: 'Now write your complete reply to my last message. I have not seen anything you wrote before this, so include in full any answer, explanation or tip I asked for, then briefly confirm what you did.',
              },
            ],
          },
        ],
      })
      .catch(() => null)
    return { reply: (follow && textOf(follow)) || textOf(first) || done, actions, language }
  }

  /**
   * Speech to text for voice chat. Gemini hears Amharic, English and a mix of both in one recording,
   * so the app never has to pick a language before the user speaks.
   */
  async transcribe(input: { audio: Buffer; mimeType: string; phrases?: string[] }) {
    const vocabulary = (input.phrases ?? []).filter(Boolean).slice(0, 60).join(', ')
    const answer = await this.gemini.generate({
      system: `You transcribe short voice messages to Meri, a personal assistant app, for a user in Ethiopia.
- Write exactly what was said, word for word, with natural punctuation. Don't answer, translate, summarise or add anything.
- Amharic must be written in Ethiopic script (ፊደል), never in Latin letters. English stays in English. If the speaker mixes both, keep each word in its own language and script.
- Numbers, amounts and times as digits when that's natural ("250 ብር", "6:30").
- If there is no clear speech (silence, noise, music, breathing), return an empty text.${vocabulary ? `\n- Words the user often says: ${vocabulary}.` : ''}
- language: "am" if mostly Amharic, "en" if mostly English, "none" if empty.`,
      label: 'transcribe',
      model: env.GEMINI_TRANSCRIBE_MODEL,
      thinking: 'low',
      json: {
        type: 'object',
        properties: { text: { type: 'string' }, language: { type: 'string', enum: ['am', 'en', 'none'] } },
        required: ['text', 'language'],
      },
      contents: [
        {
          role: 'user',
          parts: [{ inlineData: { mimeType: input.mimeType, data: input.audio.toString('base64') } }, { text: 'Transcribe this voice message.' }],
        },
      ],
    })
    try {
      const parsed = JSON.parse(textOf(answer)) as { text?: string; language?: string }
      const text = (parsed.text ?? '').trim()
      return { text, language: text ? (parsed.language === 'am' ? 'am' : detectLanguage(text)) : 'none' }
    } catch {
      return { text: '', language: 'none' }
    }
  }

  async note(input: { action: string; title: string; content: string; question?: string; language?: string }) {
    const tasks: Record<string, string> = {
      summarize: 'Summarize this note in 3–5 short bullet points ("- "). Keep the key facts, decisions and to-dos.',
      improve: 'Rewrite this note so it reads clearly and naturally. Keep the meaning, facts and the author’s voice. Return only the rewritten note.',
      continue: 'Continue writing this note naturally from where it ends, in the same voice, for one or two short paragraphs. Return only the new text.',
      checklist: 'Turn this note into an actionable checklist. Return only lines in the form "- [ ] item".',
      title: 'Suggest one short title (max 6 words) for this note. Return only the title.',
      ask: `Answer the user's question about this note: "${input.question ?? ''}". Use only the note; say so if it doesn't contain the answer.`,
    }
    const noteLanguage = detectLanguage(`${input.title}\n${input.content.slice(0, 4000)}`)
    const system = `You are Meri, a writing helper inside a notes app. ${tasks[input.action] ?? tasks.summarize}
Reply in ${noteLanguage === 'am' ? 'Amharic (Ethiopic script)' : 'the same language as the note'}. Plain text, no preamble.`
    const answer = await this.gemini.generate({
      system,
      label: `notes:${input.action}`,
      thinking: input.action === 'ask' || input.action === 'checklist' ? 'medium' : 'low',
      contents: [{ role: 'user', parts: [{ text: `TITLE: ${input.title}\n\nNOTE:\n${input.content}` }] }],
    })
    return { text: textOf(answer) }
  }

  async recommendations(input: { context: Record<string, unknown>; today: string; now: string; language?: string }) {
    const answer = await this.gemini.generate({
      system: `${persona({ ...input, name: String(input.context.firstName ?? '') })}

Give 3 short, specific recommendations for today based only on CONTEXT: one about habits/consistency, one about the day's plan, and one about wellbeing (food, water, rest or notes). Each: a title of max 6 words and a body of max 25 words. Be encouraging and concrete; mention real habit or task names.

${languageRule(input.language === 'am' ? 'am' : 'en')}

MEMORY (what you know about the user, JSON):
${memoryJson(input.context.memories)}

CONTEXT (JSON):
${boundedJson({ ...input.context, memories: undefined })}`,
      label: 'recommendations',
      thinking: 'low',
      json: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: { kind: { type: 'string', enum: ['habits', 'plan', 'wellbeing'] }, title: { type: 'string' }, body: { type: 'string' } },
              required: ['kind', 'title', 'body'],
            },
          },
        },
        required: ['items'],
      },
      contents: [{ role: 'user', parts: [{ text: 'What should I focus on today?' }] }],
    })
    try {
      const parsed = JSON.parse(textOf(answer)) as { items?: { kind: string; title: string; body: string }[] }
      return { items: (parsed.items ?? []).slice(0, 3) }
    } catch {
      return { items: [] }
    }
  }
}
