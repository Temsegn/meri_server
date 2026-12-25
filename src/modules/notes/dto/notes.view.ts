import type { Prisma } from '@prisma/client'

type NoteRow = {
  id: string
  title: string
  content: string
  category: string
  folder: string | null
  tags: string[]
  pinned: boolean
  favorite: boolean
  checklist: Prisma.JsonValue
  createdAt: Date
  updatedAt: Date
  revision: bigint
  deletedAt: Date | null
}

/** A deleted note leaves the server as its id only, so nothing of it lingers on other phones. */
export function noteView({ deletedAt, updatedAt, revision: _, ...note }: NoteRow) {
  if (deletedAt) return { id: note.id, deleted: true, updatedAt }
  return { ...note, updatedAt, deleted: false }
}
