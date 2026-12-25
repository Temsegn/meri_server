/** The sync scope of this module: its lock and its deleted-records watermark. */
export const NOTES_SCOPE = 'notes'

export const NOTE_LIMITS = {
  /** Characters of text in one note. Photos belong in Files, not inline, so a note stays small enough to sync. */
  content: 20_000,
  tags: 20,
  checklist: 200,
} as const
