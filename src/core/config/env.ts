import 'dotenv/config'
import { z } from 'zod'

const secret = z.string().min(32, 'Use at least 32 characters: openssl rand -base64 48')
const flag = z.enum(['true', 'false']).transform((value) => value === 'true')

/** An unset or empty value means "not configured". */
const unsetIfEmpty = (value: unknown) => (value === '' ? undefined : value)
const optionalUrl = z.preprocess(unsetIfEmpty, z.string().url().optional())
const optionalText = z.preprocess(unsetIfEmpty, z.string().trim().min(1).optional())

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url(),
  /** Browser origins allowed to call the API (the admin site), comma-separated. The app doesn't need CORS. */
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean)),
  /** Signs tokens and keys code digests. Changing it signs everyone out. */
  APP_SECRET: secret,
  /** Mixed into every PIN and password hash. Never change it: every PIN and password would stop working. */
  HASH_PEPPER: secret,
  /** Runs background jobs in this process. Turn off on API servers once a separate worker runs them. */
  RUN_JOBS: flag.default('true'),
  /** "console" prints messages instead of sending them; production refuses to use it. */
  SMS_PROVIDER: z.enum(['console', 'afromessage']).default('console'),
  /** AfroMessage API token (Bearer). Required when SMS_PROVIDER=afromessage. */
  AFROMESSAGE_TOKEN: optionalText,
  /** AfroMessage identifier id and approved sender name. Unset: the account's defaults. */
  AFROMESSAGE_IDENTIFIER_ID: optionalText,
  AFROMESSAGE_SENDER: optionalText,
  /** Most SMS per day (Addis Ababa time). Protects the SMS budget from abuse. */
  SMS_DAILY_LIMIT: z.coerce.number().int().positive().default(20_000),
  /** "console" prints push messages instead of sending them; "fcm" sends them with Firebase Cloud Messaging. */
  PUSH_PROVIDER: z.enum(['console', 'fcm']).default('console'),
  /** Path to the Firebase service-account JSON file (secret). Required when PUSH_PROVIDER=fcm. */
  FIREBASE_SERVICE_ACCOUNT_FILE: optionalText,
  /** Chapa secret key (CHASECK_TEST-… or CHASECK-…). Unset: Premium can't be bought. */
  CHAPA_SECRET_KEY: optionalText,
  /** The secret hash set with the webhook in the Chapa dashboard; webhooks signed with it (or the key) are read. */
  CHAPA_WEBHOOK_SECRET: optionalText,
  /** Where Chapa sends the user after paying. Unset: Chapa's own receipt page. */
  CHAPA_RETURN_URL: optionalUrl,
  /** Withdrawals send real money through Chapa only when this is true. */
  CHAPA_PAYOUTS_ENABLED: flag.default('false'),
  /** S3-compatible file storage (Cloudflare R2 in production: https://<account>.r2.cloudflarestorage.com). Unset: Files is off. */
  S3_ENDPOINT: optionalUrl,
  S3_REGION: z.string().default('auto'),
  S3_BUCKET: optionalText,
  S3_ACCESS_KEY_ID: optionalText,
  /** Secret. */
  S3_SECRET_ACCESS_KEY: optionalText,
  /** smtp(s)://user:pass@host:port. Unset: emails are printed (development only; production refuses to send). */
  SMTP_URL: optionalUrl,
  MAIL_FROM: z.string().min(3).default('Meri <no-reply@meri.et>'),
  /** The admin website, for links in admin emails (invites). */
  ADMIN_SITE_URL: z.string().url().default('http://localhost:3000'),
}).refine((env) => env.SMS_PROVIDER !== 'afromessage' || env.AFROMESSAGE_TOKEN, {
  message: 'Set AFROMESSAGE_TOKEN to send texts with AfroMessage.',
  path: ['AFROMESSAGE_TOKEN'],
})
.refine((env) => env.PUSH_PROVIDER !== 'fcm' || env.FIREBASE_SERVICE_ACCOUNT_FILE, {
  message: 'Set FIREBASE_SERVICE_ACCOUNT_FILE to send push messages with Firebase.',
  path: ['FIREBASE_SERVICE_ACCOUNT_FILE'],
})

const parsed = schema.safeParse(process.env)
if (!parsed.success) {
  const problems = parsed.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`).join('\n')
  throw new Error(`Invalid environment:\n${problems}`)
}

/** Checked once at startup; the app never reads process.env directly. */
export const env = parsed.data
