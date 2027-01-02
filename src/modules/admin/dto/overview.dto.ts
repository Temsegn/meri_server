import { z } from 'zod'
import { AREA_NAMES } from '../constants/activity'
import { PERIODS } from '../constants/period'

export const reportQuery = z.object({ period: z.enum(PERIODS).default('30') }).strict()

export const listAuditQuery = z
  .object({
    area: z.enum(AREA_NAMES).optional(),
    /** What one admin did. */
    actorId: z.string().uuid().optional(),
    /** What was done to one user. */
    userId: z.string().uuid().optional(),
    /** `nextCursor` from the previous page. */
    cursor: z.string().uuid().optional(),
  })
  .strict()

export const USER_FILTERS = ['all', 'premium', 'free', 'suspended'] as const

export const listUsersQuery = z
  .object({
    /** Part of a name or email, or of a phone number in any form (0911…, +251911…). */
    search: z.string().trim().min(1).max(80).optional(),
    show: z.enum(USER_FILTERS).default('all'),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
  })
  .strict()

export type ReportQuery = z.infer<typeof reportQuery>
export type ListAuditQuery = z.infer<typeof listAuditQuery>
export type ListUsersQuery = z.infer<typeof listUsersQuery>
