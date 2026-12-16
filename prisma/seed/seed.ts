/**
 * Seeds the super admin (always) and, when SEED_DEMO=true and no demo users exist yet,
 * a few staff and customer accounts for trying the app and the admin tools locally.
 * Safe to run repeatedly.
 */
import 'dotenv/config'
import { PrismaClient, type Role } from '@prisma/client'
import { hash } from '@node-rs/argon2'

const prisma = new PrismaClient()
const DAY = 86_400_000
const ago = (days: number) => new Date(Date.now() - days * DAY)

const DEMO_DOMAIN = 'demo.meri.local'

const STAFF: { key: string; name: string; role: Role }[] = [
  { key: 'selam', name: 'Selam Girma', role: 'ADMIN' },
  { key: 'yonas', name: 'Yonas Bekele', role: 'ADMIN' },
]

const CUSTOMERS: { key: string; name: string; days: number; suspended?: boolean }[] = [
  { key: 'ava', name: 'Ava Morgan', days: 88 },
  { key: 'noah', name: 'Noah Kim', days: 85 },
  { key: 'maya', name: 'Maya Patel', days: 80 },
  { key: 'abebe', name: 'Abebe Kebede', days: 76 },
  { key: 'hana', name: 'Hana Tesfaye', days: 70 },
  { key: 'dawit', name: 'Dawit Alemu', days: 66, suspended: true },
]

async function main() {
  const adminEmail = (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase()
  const adminPassword = process.env.ADMIN_PASSWORD ?? ''
  if (!adminEmail || adminPassword.length < 12) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (12+ chars)')

  // The account from the environment is always the super admin.
  await prisma.user.upsert({
    where: { email: adminEmail },
    create: { email: adminEmail, name: process.env.ADMIN_NAME ?? 'Super Admin', role: 'SUPER_ADMIN', passwordHash: await hash(adminPassword) },
    update: { role: 'SUPER_ADMIN', status: 'ACTIVE' },
  })
  console.log(`✓ super admin: ${adminEmail}`)

  if (process.env.SEED_DEMO !== 'true') return console.log('SEED_DEMO is off — super admin only.')
  if (await prisma.user.count({ where: { email: { endsWith: `@${DEMO_DOMAIN}` } } })) {
    return console.log('Demo accounts already present — skipped.')
  }

  const passwordHash = await hash(process.env.DEMO_PASSWORD ?? 'Demo-password-1')
  for (const member of STAFF) {
    await prisma.user.create({ data: { email: `${member.key}@${DEMO_DOMAIN}`, name: member.name, role: member.role, passwordHash, createdAt: ago(89) } })
  }
  for (const customer of CUSTOMERS) {
    await prisma.user.create({
      data: {
        email: `${customer.key}@${DEMO_DOMAIN}`,
        name: customer.name,
        passwordHash,
        status: customer.suspended ? 'SUSPENDED' : 'ACTIVE',
        createdAt: ago(customer.days),
      },
    })
  }

  console.log(`
Seeded.
  Super admin : ${adminEmail}  (ADMIN_PASSWORD)
  Admins      : ${STAFF.map((s) => `${s.key}@${DEMO_DOMAIN}`).join(', ')}  (DEMO_PASSWORD)
  Customers   : ${CUSTOMERS.map((c) => `${c.key}@${DEMO_DOMAIN}`).join(', ')}  (DEMO_PASSWORD)`)
}

main()
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
