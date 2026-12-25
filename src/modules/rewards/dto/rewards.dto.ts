import { z } from 'zod'
import { CODE_ALPHABET, CODE_LENGTH } from '../constants/rewards.constants'

export const claimInviteSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`), 'Enter the 7-character invite code.'),
  })
  .strict()

export type ClaimInviteDto = z.infer<typeof claimInviteSchema>
