type VaultRow = { iterations: number | null; salt: string | null; iv: string | null; data: string | null; updatedAt: Date; revision: bigint; deletedAt: Date | null }

/** A removed vault leaves the server as the fact that it was removed. */
export function vaultView({ iterations, salt, iv, data, updatedAt, deletedAt }: VaultRow) {
  if (deletedAt) return { deleted: true, updatedAt }
  return { deleted: false, updatedAt, iterations, salt, iv, data }
}
