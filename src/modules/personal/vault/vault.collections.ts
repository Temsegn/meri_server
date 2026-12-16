import { z } from 'zod'
import type { CollectionHandler } from '../../synchronization/handlers/collection-registry'

const base64 = (max: number) => z.string().min(1).max(max).regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Must be base64.')

/**
 * The password vault, zero-knowledge: the server only ever stores the encrypted envelope that the app
 * produces (PBKDF2-SHA256 key, AES-256-GCM; mobile_app/lib/domain/vault_crypto.dart). `.strict()` refuses any
 * other field, so a buggy client can never sync a password, site or username in plain text.
 */
export const vaultSchema = z
  .object({
    v: z.literal(1),
    kdf: z.literal('PBKDF2-SHA256'),
    iterations: z.number().int().min(100_000).max(10_000_000),
    salt: base64(256),
    iv: base64(256),
    data: base64(4_000_000),
  })
  .strict()
export type VaultEnvelope = z.infer<typeof vaultSchema>

export const vaultCollections: CollectionHandler[] = [{ owner: 'vault', collection: 'meta', field: 'vault', keyedBy: 'field', maxBytes: 4_200_000, schema: vaultSchema }]
