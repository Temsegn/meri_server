/**
 * Creates the first super admin, the one nobody can invite. Safe to run on every start: it does nothing once any
 * super admin exists. Reads FIRST_ADMIN_NAME, FIRST_ADMIN_EMAIL, FIRST_ADMIN_PHONE and FIRST_ADMIN_PASSWORD.
 *   npm run db:seed      (production: node dist/seed.js, run by docker-entrypoint.sh)
 */
import { Logger } from '@nestjs/common'
import { PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { phoneSchema } from './common/validation/phone'
import { HashingService } from './core/security/hashing.service'

const logger = new Logger('Seed')

const firstAdmin = z.object({
  FIRST_ADMIN_NAME: z.string().trim().min(2),
  FIRST_ADMIN_EMAIL: z.string().trim().toLowerCase().email(),
  FIRST_ADMIN_PHONE: phoneSchema,
  FIRST_ADMIN_PASSWORD: z.string().min(12, 'Use at least 12 characters.'),
})

async function seed() {
  const prisma = new PrismaClient()
  try {
    if (await prisma.user.count({ where: { role: 'SUPER_ADMIN' } })) return logger.log('A super admin exists; nothing to do.')
    const input = firstAdmin.safeParse(process.env)
    if (!input.success) {
      return logger.warn(`No super admin yet. Set ${input.error.issues.map((issue) => issue.path.join('.')).join(', ')} to create the first one.`)
    }
    const { FIRST_ADMIN_NAME: name, FIRST_ADMIN_EMAIL: email, FIRST_ADMIN_PHONE: phone, FIRST_ADMIN_PASSWORD: password } = input.data
    const passwordHash = await new HashingService().hash(password)
    // The account (users) and its password (auth) are written together, as the invite flow does.
    await prisma.user.create({ data: { name, email, phone, role: 'SUPER_ADMIN', credential: { create: { passwordHash } } } })
    logger.log(`First super admin created: ${email}. Remove FIRST_ADMIN_PASSWORD from the environment now.`)
  } finally {
    await prisma.$disconnect()
  }
}

void seed()
