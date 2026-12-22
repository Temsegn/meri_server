import { z } from 'zod'

/** A record id in a path, such as /admin/users/:id. */
export const idSchema = z.string().uuid('Unknown id.')
