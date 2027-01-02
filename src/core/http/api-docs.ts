import type { INestApplication } from '@nestjs/common'
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger'

/** Operation titles by operation id (Controller_method). */
const TITLES: Record<string, string> = {
  Auth_sendCode: 'Email a 6-digit code',
  Auth_verifyCode: 'Verify an emailed code',
  Auth_register: 'Create an account',
  Auth_signIn: 'Sign in with email and PIN',
  Auth_resetPin: 'Reset a forgotten PIN',
  Auth_restore: 'Restore a deleted account',
  Auth_refresh: 'Refresh the access token',
  Account_confirm: 'Confirm with PIN or password before a sensitive action',
  Account_changePin: 'Change PIN',
  Account_listSessions: 'List signed-in devices',
  Account_signOutDevice: 'Sign out a device',
  Admin_signIn: 'Sign in with email and password',
  Admin_verify: 'Verify the emailed sign-in code',
  Admin_invite: 'Invite an admin',
  Admin_acceptInvite: 'Accept an admin invite',
  Admin_forgotPassword: 'Email a password reset code',
  Admin_verifyReset: 'Check the emailed reset code',
  Admin_resetPassword: 'Set a new password after the emailed code',
  AdminCourses_list: 'List courses',
  AdminCourses_view: 'Get a course',
  AdminCourses_create: 'Create a course',
  AdminCourses_update: 'Update a course',
  AdminCourses_delete: 'Delete a course',
  AdminMessages_list: 'List sent messages',
  AdminMessages_send: 'Send a message to users',
  AdminPayments_list: 'List payments',
  AdminPremium_grant: 'Grant Premium',
  AdminPremium_end: 'End Premium',
  AdminUsers_list: 'List users',
  AdminUsers_view: 'Get a user',
  AdminUsers_setStatus: 'Suspend or reactivate a user',
  AdminUsers_team: 'List admins',
  AdminUsers_remove: 'Remove an admin',
  AdminWithdrawals_list: 'List withdrawal requests',
  AdminWithdrawals_resolve: 'Approve or reject a withdrawal',
  Assistant_usage: 'Get how many questions are left',
  Assistant_chat: 'Ask the assistant',
  Assistant_transcribe: 'Write down a voice recording',
  Assistant_note: 'Get help with a note',
  Courses_list: 'List courses',
  Courses_view: 'Get a course',
  Courses_markDone: 'Mark a course step done',
  Files_startUpload: 'Start an upload',
  Files_complete: 'Finish an upload',
  Files_download: 'Get a download link',
  Me_me: 'Get my account',
  Me_update: 'Update my profile',
  Me_delete: 'Delete my account',
  Notifications_list: 'List notifications',
  Notifications_registerDevice: 'Register this phone for push',
  Payments_checkout: 'Start a Chapa checkout',
  Payments_find: 'Get a payment',
  Rewards_invite: 'Get my invite code',
  Rewards_claim: 'Claim an invitation',
  AdminYoutube_list: 'List YouTube channels',
  AdminYoutube_save: 'Add or change a YouTube channel',
  AdminYoutube_subscribers: 'List who was verified on a channel',
  Youtube_status: 'List YouTube channels to follow',
  Youtube_start: 'Start the YouTube subscription check',
  Ads_summary: 'Get my ad points',
  AdminPlatform_summary: 'Get the platform balance',
  AdminPlatform_list: 'List platform balance entries',
  AdminPlatform_transfer: 'Send ETB to a user’s wallet',
  AdminSettings_get: 'Get prices, rewards and limits',
  AdminSettings_update: 'Change prices, rewards and limits',
  Subscriptions_plans: 'List Premium plans',
  Subscriptions_status: 'Get my Premium status',
  Wallet_summary: 'Get my wallet balance',
  Wallet_banks: 'List banks for withdrawals',
  Wallet_withdraw: 'Request a withdrawal',
  Wallet_listWithdrawals: 'List my withdrawals',
  Health_check: 'Health check (process and database)',
  Health_live: 'Liveness (process only)',
  Health_ready: 'Readiness (may receive traffic)',
}

/** Section order: sign-in and account, everyday features, money, Premium, courses, administration, system. */
const TAG_ORDER = [
  'App: Sign up and sign in',
  'App: My account',
  'App: Signed in',
  'Admin: Sign in and access',
  'App: Tasks',
  'App: Habits',
  'App: Reminders',
  'App: Notes',
  'App: Files',
  'App: Food',
  'App: Vault',
  'App: Notifications',
  'App: Finance',
  'App: Wallet',
  'App: Payments',
  'Admin: Payments',
  'Admin: Withdrawals',
  'Admin: Platform balance',
  'App: Rewards',
  'App: Premium',
  'Admin: Premium',
  'Admin: Settings',
  'App: Courses',
  'Admin: Courses',
  'Admin: Messages',
  'Admin: Users and team',
  'System',
]

/** Every data area syncs the same way. */
const SYNC: Record<string, string> = { pull: 'Get changes since a cursor', push: 'Send local changes' }

const sentence = (name: string) => {
  const words = name.replace(/([A-Z])/g, ' $1').trim().toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** The one error shape every failure uses (see ErrorFilter). */
const errorSchema = {
  type: 'object',
  required: ['error'],
  properties: {
    error: {
      type: 'object',
      required: ['code', 'message', 'requestId'],
      properties: {
        code: { type: 'string', example: 'VALIDATION_FAILED' },
        message: { type: 'string', example: 'Check the highlighted fields.' },
        fields: { type: 'object', additionalProperties: { type: 'string' }, example: { email: 'Enter a valid email.' } },
        requestId: { type: 'string', example: '5b0f2c1e-8d7a-4c1b-9f3e-2a6d4e8b1c90' },
      },
    },
  },
}

const failure = (description: string) => ({ description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } })

/** Titles every operation and adds the errors it can return, so each route documents itself the same way. */
function polish(doc: OpenAPIObject): OpenAPIObject {
  doc.components = { ...doc.components, schemas: { ...doc.components?.schemas, Error: errorSchema } }
  // Listed sections first, in TAG_ORDER; any new section not yet listed follows.
  const used = new Set(Object.values(doc.paths).flatMap((path) => Object.values(path).flatMap((op) => (op as { tags?: string[] }).tags ?? [])))
  doc.tags = [...TAG_ORDER.filter((name) => used.has(name)), ...[...used].filter((name) => !TAG_ORDER.includes(name)).sort()].map((name) => ({ name }))
  for (const path of Object.values(doc.paths)) {
    for (const op of Object.values(path)) {
      if (!op || typeof op !== 'object' || !('responses' in op)) continue
      const id = String(op.operationId ?? '')
      const method = id.split('_').pop() ?? ''
      op.summary ??= TITLES[id] ?? SYNC[method] ?? sentence(method)
      const errors: Record<string, ReturnType<typeof failure>> = {}
      if (op.requestBody || op.parameters?.length) errors[400] = failure('Invalid input')
      if (op.security?.length) {
        errors[401] = failure('Not signed in, or the session ended')
        errors[403] = failure('Not allowed for this account')
      }
      if (!op.tags?.includes('System')) errors[429] = failure('Too many requests; retry after the Retry-After header')
      errors[500] = failure('Unexpected error')
      op.responses = { ...op.responses, ...errors }
    }
  }
  return doc
}

/** Interactive API docs at /api/docs, with the raw OpenAPI document at /api/docs/openapi.json. */
export function setupApiDocs(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('Meri API')
    .setDescription(
      [
        'The API behind the Meri app: tasks, habits, money, notes, files and more, synced across phones.',
        '',
        '**Sign in:** `POST /auth/sign-in` with email and PIN returns an access token (15 minutes) and a refresh token.',
        'Send the access token as `Authorization: Bearer <token>`; renew it with `POST /auth/refresh`.',
        '',
        '**Sync:** each data area has `GET /<area>/changes?since=<cursor>` to download changes and `POST /<area>/changes` to upload them.',
        '',
        '**Errors** always look like `{ "error": { "code", "message", "fields"?, "requestId" } }`.',
      ].join('\n'),
    )
    .setVersion('1.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'The access token from sign-in.' })
    .build()

  SwaggerModule.setup('api/docs', app, () => polish(SwaggerModule.createDocument(app, config, { operationIdFactory: (controller, method) => `${controller.replace(/Controller$/, '')}_${method}` })), {
    customSiteTitle: 'Meri API',
    jsonDocumentUrl: 'api/docs/openapi.json',
    swaggerOptions: { persistAuthorization: true, displayRequestDuration: true, docExpansion: 'none', filter: true },
  })
}
