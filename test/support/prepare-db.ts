/** Applies new migrations to the test database (nothing is deleted). Tests never depend on what earlier runs left. */
import 'dotenv/config'
import { execSync } from 'node:child_process'

const url = process.env.TEST_DATABASE_URL
if (!url) throw new Error('Set TEST_DATABASE_URL in .env.')
const host = new URL(url).hostname
if (!['localhost', '127.0.0.1'].includes(host)) throw new Error(`Tests only use a local database, not "${host}".`)
execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url }, stdio: 'ignore' })
