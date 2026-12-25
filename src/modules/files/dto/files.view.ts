type FileRow = { id: string; name: string; type: string; size: number; folder: string | null; createdAt: Date; updatedAt: Date; revision: bigint; deletedAt: Date | null; status?: string }

/** Phones only ever see finished files; a deleted one leaves the server as its id only. */
export function fileView({ deletedAt, updatedAt, revision: _, status: __, ...file }: FileRow) {
  if (deletedAt) return { id: file.id, deleted: true, updatedAt }
  return { ...file, updatedAt, deleted: false }
}
