import { z } from 'zod'
import { changedAtSchema, deletionFields } from '../../../core/sync/sync'
import { VAULT_LIMITS } from '../constants/vault.constants'

const base64 = (min: number, max: number) =>
  z
    .string()
    .min(min)
    .max(max)
    .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/, 'Send base64.')

/** The whole encrypted vault, replaced on every save; or its removal (a forgotten master password). */
const vaultChange = z.discriminatedUnion('deleted', [
  z.object(deletionFields).strict(),
  z
    .object({
      deleted: z.literal(false),
      updatedAt: changedAtSchema,
      iterations: z.number().int().min(VAULT_LIMITS.minIterations).max(VAULT_LIMITS.maxIterations),
      /** 16 to 64 bytes. */
      salt: base64(24, 88),
      /** AES-GCM's 12 bytes. */
      iv: base64(16, 16),
      /** At least the 16-byte GCM tag. */
      data: base64(24, VAULT_LIMITS.data),
    })
    .strict(),
])

export const pushChangesSchema = z.object({ vault: vaultChange }).strict()

export type PushChangesDto = z.infer<typeof pushChangesSchema>
