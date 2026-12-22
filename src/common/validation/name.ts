import { z } from 'zod'

/** A person's name as they want it shown: 2 to 80 characters, spaces trimmed. */
export const nameSchema = z.string().trim().min(2, 'Enter your name.').max(80)
