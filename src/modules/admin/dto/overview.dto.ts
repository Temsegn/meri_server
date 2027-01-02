import { z } from 'zod'

export const listAuditQuery = z
  .object({
    /** The first part of an action, such as "users" or "settings". */
    action: z.string().regex(/^[a-z-]{1,30}$/).optional(),
    /** `nextCursor` from the previous page. */
    cursor: z.string().uuid().optional(),
  })
  .strict()

export type ListAuditQuery = z.infer<typeof listAuditQuery>
