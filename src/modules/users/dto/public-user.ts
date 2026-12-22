import type { Role } from '@prisma/client'

/** What a client may see of a user: never hashes or try counts. Email is null for app users. */
export type PublicUser = { id: string; name: string; phone: string; role: Role; email: string | null }

export const toPublicUser = ({ id, name, phone, role, email }: PublicUser): PublicUser => ({ id, name, phone, role, email })
