import { z } from 'zod'

const reason = z.string().trim().min(3, 'Say why, in a few words.').max(300)

export const grantPremiumSchema = z.object({ months: z.number().int().min(1).max(12), reason }).strict()
export const endPremiumSchema = z.object({ reason }).strict()

export type GrantPremiumDto = z.infer<typeof grantPremiumSchema>
export type EndPremiumDto = z.infer<typeof endPremiumSchema>
