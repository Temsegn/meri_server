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
  /** Database connections this process keeps open. Size it so every API and worker instance together stays under the
   * database's (or pooler's) limit. Ignored when DATABASE_URL already sets connection_limit. */
  DB_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
  /** Seconds a query waits for a free connection before the request gets 503 BUSY. */
  DB_POOL_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(60).default(10),
  /** How long a live session is remembered between checks, per instance (0 = check the database on every request). */
  ACCESS_CACHE_SECONDS: z.coerce.number().int().min(0).max(60).default(10),
  /** "json" writes one JSON object per log line (for log search); "text" is easier to read in a terminal. */
  LOG_FORMAT: z.enum(['json', 'text']).optional(),
  /** Bearer token Prometheus sends to GET /api/v1/metrics. Unset: the endpoint is off. */
  METRICS_TOKEN: z.preprocess(unsetIfEmpty, z.string().min(24, 'Use at least 24 characters').optional()),
  /** Longest a request may take before the server drops it, in seconds. */
  HTTP_REQUEST_TIMEOUT_SECONDS: z.coerce.number().int().min(5).max(300).default(30),
  /** Browser origins allowed to call the API (the admin site), comma-separated. The app doesn't need CORS. */
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean)),
  /** Signs tokens and keys code digests. Changing it signs everyone out. */
  APP_SECRET: secret,
  /** Mixed into every PIN and password hash. Never change it: every PIN and password would stop working. */
  HASH_PEPPER: secret,
  /** Runs background jobs in this process. Turn off on API servers once a separate worker (dist/worker.js) runs them. */
  RUN_JOBS: flag.default('true'),
  /** Serves the API docs at /api/docs. On by default; set false to hide them. */
  API_DOCS: flag.default('true'),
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
  /** Google sign-in, only to check that a user follows the YouTube channel. Unset: that check is off. */
  GOOGLE_CLIENT_ID: optionalText,
  /** Secret. */
  GOOGLE_CLIENT_SECRET: optionalText,
  /** This server's callback, registered with Google: https://<host>/api/v1/rewards/youtube/callback */
  GOOGLE_REDIRECT_URI: optionalUrl,
  /** The channel users follow to earn, until a super admin sets one (starts with UC). */
  YOUTUBE_CHANNEL_ID: optionalText,
  YOUTUBE_CHANNEL_NAME: optionalText,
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
  MAIL_DAILY_LIMIT: z.coerce.number().int().positive().default(5_000),
  /** The admin website, for links in admin emails (invites). */
  ADMIN_SITE_URL: z.string().url().default('http://localhost:3000'),
}).refine((env) => env.PUSH_PROVIDER !== 'fcm' || env.FIREBASE_SERVICE_ACCOUNT_FILE, {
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
