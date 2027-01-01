/** Speech written down for one user in a day. Background noise can start a recording, so this is well above the asks. */
export const TRANSCRIPTIONS_PER_DAY = 60
/** About four minutes of the app's recordings. */
export const MAX_AUDIO_BYTES = 1_000_000
/** More app data than this is trimmed, so one request can't become expensive. */
export const MAX_DATA_CHARS = 60_000

/** For each of at most two tries; the app waits 60 s for a chat, 30 s for speech and 90 s for a note. */
export const CHAT = { maxOutputTokens: 4_096, timeoutMs: 25_000 }
/** A little thinking hears Amharic clearly better. */
export const SPEECH = { thinking: 'low' as const, maxOutputTokens: 4_096, timeoutMs: 13_000 }
export const NOTE = { maxOutputTokens: 32_768, timeoutMs: 40_000 }
