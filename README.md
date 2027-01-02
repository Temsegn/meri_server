# Meri API

NestJS + Prisma + Postgres. Built step by step: each step adds at most five endpoints.

```sh
cp .env.example .env
npm install
npm run db:migrate     # apply migrations to the local database
npm run db:seed        # the first super admin, from FIRST_ADMIN_* in .env
npm run dev            # http://localhost:4000/api/v1
npm run typecheck
npm test               # unit tests
npm run test:e2e       # builds, migrates TEST_DATABASE_URL, runs the API in-process against it
npm run test:load      # 1,000 sign-ups at once against a local API (API_URL)
npm run test:load:mixed  # mixed app traffic over local APIs (API_URLS), prints rps and P50/P95/P99
npm run test:outage    # cuts a local API off its database and checks it answers 503 and recovers
```

Swagger (development only, never in production): http://localhost:4000/api/docs. Request bodies are drawn from the
same Zod schemas that validate them (`@ZodBody(schema)`), so the docs always match.

In Docker, from the repository root: `docker compose up -d --build api` runs the API (container `meriserver`) in
development mode against the compose Postgres, with secrets from `server/.env`. Sign-in codes and admin links are emailed: they land in Mailpit at http://localhost:8025.

## Layout

```
src/
  main.ts · app.module.ts
  core/        infrastructure, no business rules, never imports modules
               config · database · http · access · security · queue · mail · storage · audit · metrics · health
               sync (shared pull/push mechanics: revisions, last change wins, deletions; no business rules)
  common/      small tools used by 2+ modules, no business rules
               validation · time · money
  modules/     each owns its tables and its business rules
               auth           emailed codes, email + PIN sign-in, sessions and devices, admin sign-in
               users          users table, profile (/me), account deletion, admin team
               notifications  in-app, sign-in alerts, push tokens, broadcasts
               habits         habits and habit logs
               tasks          tasks and daily reviews
               reminders      alarms and reminders
               notes          notes and checklists
               files          user files: upload, download, storage quota
               vault          passwords and secrets, encrypted on the phone; the server never reads them
               memory         things the user asks the assistant to remember
               finance        categories, transactions, budgets, loans and loan payments
               food           foods, meals, water
               courses        courses, steps, progress
               payments       receipts and the review queue
               subscriptions  Premium plans, periods, limits (AI, storage)
               wallet         ETB ledger and withdrawals
               rewards        invitations, ad points, YouTube channels
               ai             assistant chat (Gemini)
               admin          dashboard and audit log viewer
prisma/        schema · migrations · seed
deploy/        monitoring (Prometheus, Grafana)
test/          unit/<area> · e2e/<area> · support · load
```

Inside a module (only the folders it needs):

```
<name>.module.ts   wiring; exports only what other modules may use
controllers/       HTTP only
services/          business rules
repositories/      the only code that touches the module's tables
dto/               request and response shapes (Zod)
events/            events it publishes and handlers for events it listens to
jobs/              scheduled and queued work
constants/         limits and fixed values
```

Each data module syncs its own records: its own pull and push endpoints and its own tables, built on `core/sync`.
Modules read from each other through exported services and react to each other through events.
No module writes another module's tables, and there are no import cycles.

## Endpoints

| Endpoint | Body | Answer |
|---|---|---|
| `POST /auth/email/code` | `email` | `expiresInSeconds`, `resendAfterSeconds` (+ `devCode` when `SMTP_URL` is empty); emails a 6-digit code, one a minute, 5 an hour per address |
| `POST /auth/email/verify` | `email`, `code` | `proof` (15 min, works once), `registered`, `firstName`, `pinLocked`; `deleted` for a deleted account |
| `POST /auth/register` | `proof`, `name`, `pin` (6 digits, any), `device` | `user`, `accessToken`, `refreshToken`, `accessTokenExpiresIn` |
| `POST /auth/sign-in` | `email`, `pin`, `device` | same as register; no code, on any device. An unknown email and a wrong PIN both get 401 `WRONG_EMAIL_OR_PIN`; the 5th wrong PIN locks it (`PIN_LOCKED`, reset by email) |
| `POST /auth/refresh` | `refreshToken` | `accessToken`, `refreshToken`, `accessTokenExpiresIn` |
| `POST /auth/pin/reset` | `proof`, `pin`, `device` | same as register; every other device is signed out |
| `POST /auth/restore` | `proof`, `pin`, `device` | a deleted account comes back with its data and a new PIN; same answer as register |
| `POST /auth/sign-out` | (signed in) | 204 |
| `GET /auth/sessions` | (signed in) | `items`: `id`, `device`, `createdAt`, `lastUsedAt`, `current` |
| `POST /auth/sessions/:id/sign-out` | (signed in) | 204 |
| `POST /auth/pin/change` | `currentPin`, `newPin` (signed in) | 204; other devices are signed out |
| `POST /auth/confirm` | `pin` (app users) or `password` (super admins), signed in | `confirmToken` for this device, 5 minutes; asked before sensitive actions (withdrawals, vault, deleting the account, changing the email) |
| `POST /auth/email/change` | `proof` for the new email, `confirmToken` (signed in) | `user`; the old address gets an email |
| `POST /auth/admin/sign-in` | `email`, `password` | `challenge`, `maskedEmail`; a code is emailed to the admin every time |
| `POST /auth/admin/sign-in/verify` | `challenge`, `code`, `device` | `user`, tokens; the session ends after 12 hours, or 20 minutes without a request |
| `POST /auth/admin/invite` | `name`, `email` (super admin) | 201; emails a link (48 hours); inviting an existing admin resets their password |
| `POST /auth/admin/password/forgot` | `email` | 202 always; an admin's email gets a code |
| `POST /auth/admin/password/verify` | `email`, `code` | `proof` (15 minutes, once); any failure is 400 `RESET_CODE_INVALID` |
| `POST /auth/admin/password/reset` | `proof`, `newPassword` | 204; unlocks the account and ends its sessions; then sign in as usual |
| `POST /auth/admin/invite/accept` | `token`, `password`, `device` | `user`, tokens; the emailed link proves the address |
| `POST /auth/admin/password/change` | `currentPassword`, `newPassword` (super admin) | 204; other sessions are signed out; a wrong current password is 400 `WRONG_PASSWORD` |

The first super admin is created by `npm run db:seed` (production: on container start) from `FIRST_ADMIN_*`.

Every other route needs `Authorization: Bearer <accessToken>`.

### Users

| Endpoint | Body | Answer |
|---|---|---|
| `GET /me` | (signed in) | the profile: `id`, `name`, `phone`, `role`, `email`, `language`, `calendar`, `createdAt` |
| `PATCH /me` | any of `name`, `language` (`en` default, `am`), `calendar` (`gregorian` default, `ethiopian`), `phone` (optional Ethiopian mobile, `null` removes it; never used to sign in) | the profile; 409 `PHONE_TAKEN` if another account has the number |
| `POST /me/delete` | `confirmToken` (app users) | 204; the account is marked deleted and every device signed out at once; the data stays, and signing up again with the number restores it |

Super admins only; every call is written to the audit log:

| Endpoint | Body | Answer |
|---|---|---|
| `GET /admin/users` | query `search` (a name, an email, or a phone number in any form), `cursor` | `items` (50, newest first: `id`, `name`, `email`, `phone`, `createdAt`, `status`), `nextCursor` |
| `GET /admin/users/:id` | | account details and `status` (`active`, `suspended`, `deleted`); never notes, money, files or secrets |
| `POST /admin/users/:id/status` | `status: "suspended"` with `reason`, or `status: "active"` | the account; suspending refuses it at once and ends every session; sign-in shows the reason |
| `GET /admin/overview` | | `users`, `suspended`, `premium`, `audience` (`all`, `en`, `am`: who a message reaches), `signUps` (30 Addis Ababa days), `withdrawalsToReview`, `push` (`live`: messages also reach phones; `devices`) |
| `GET /admin/audit` | query `action` (first part, such as `users`), `cursor` | `items` (50, newest first: `id`, `actorId`, `actorName`, `action`, `targetId`, `detail`, `createdAt`), `nextCursor` |
| `GET /admin/team` | | `items`: the super admins |
| `POST /admin/team/:id/remove` | | 204; never yourself or the last one; inviting the same email again brings them back |

### Notifications

| Endpoint | Body | Answer |
|---|---|---|
| `PUT /notifications/device` | `token`, `platform` (`android`, `ios`), signed in | 204; this sign-in's push token. A phone's token moves to whoever signs in on it last |
| `GET /notifications` | query `cursor` | `items` (30, newest first: `id`, `type`, `title`, `body`, `readAt`, `createdAt`), `nextCursor`, `unreadCount` |
| `POST /notifications/:id/read` | | 204 |
| `POST /notifications/read-all` | | 204 |
| `GET /notifications/settings` | | `message`, `payment`, `withdrawal`, `reward`: which kinds of push are on (all at first) |
| `PATCH /notifications/settings` | any of those four, `true`/`false` | the settings. Security alerts (new sign-in, PIN changed) can't be turned off |

Every notification is kept in the list; a push goes to each signed-in device unless its kind is turned off.
Pushes are sent in the background with retries; a signed-out device or uninstalled app is forgotten.
`PUSH_PROVIDER=console` (default) prints them; `PUSH_PROVIDER=fcm` sends them with Firebase and needs
`FIREBASE_SERVICE_ACCOUNT_FILE`, the path to the service-account JSON (a secret: never commit it).

Super admins (audited):

| Endpoint | Body | Answer |
|---|---|---|
| `POST /admin/messages` | `title` (1–80), `body` (1–500), `language` (`en`, `am`; leave out for everyone) | 202, the message. App users get it as a `message` notification, 500 at a time in the background; `finishedAt` is set when all have it |
| `GET /admin/messages` | query `cursor` | `items` (30, newest first: `id`, `senderId`, `title`, `body`, `language`, `recipients`, `createdAt`, `finishedAt`), `nextCursor` |

### Habits (synced)

The app works offline; it pulls what changed since its last sync, pushes what it changed, then pulls again.

| Endpoint | Body | Answer |
|---|---|---|
| `GET /habits/changes` | query `since` (from the last pull; leave out the first time) | `habits`, `logs`, `challenges` changed since then (500 at most, deleted ones as `{ id, deleted: true }`), `since` for next time, `more`; 409 `RESYNC_REQUIRED` after 90+ days away: pull again with no `since` and replace what the phone has |
| `POST /habits/changes` | `habits`, `logs`, `challenges`: whole records with `deleted: false`, or `{ id, deleted: true }` (logs: `habitId` + `date`), each with the phone's `updatedAt`; 100 changes at most | 204; 413 `TOO_MANY_CHANGES` above 100 |

Rules (core/sync, shared by every synced module): the newer `updatedAt` wins, capped at the server's clock;
a deleted habit or challenge stays deleted (its check-ins go with it), while a day can be checked again;
another user's ids are ignored and never shown; deleted records are removed after 90 days.

### Tasks (synced)

The daily plan, synced the same way as habits.

| Endpoint | Body | Answer |
|---|---|---|
| `GET /tasks/changes` | query `since` | `tasks`, `reviews` changed since then (500 at most; deleted tasks as `{ id, deleted: true }`, deleted reviews as `{ date, deleted: true }`), `since`, `more`; 409 `RESYNC_REQUIRED` after 90+ days away |
| `POST /tasks/changes` | `tasks`: whole records (`title` 1–120, `date`, `time` `HH:mm`?, `priority` `high`/`medium`/`low`, `category`?, `description`?, `reminder`, `important`, `done`) or `{ id, deleted: true }`; `reviews`: one per `date` (`completed`, `missed`, `wentWell`, `improve`, up to 2000 each) or `{ date, deleted: true }`; each with the phone's `updatedAt`; 100 changes at most | 204; 413 `TOO_MANY_CHANGES` above 100 |

A deleted task stays deleted; a day's review comes back when written again.

### Notes (synced)

| Endpoint | Body | Answer |
|---|---|---|
| `GET /notes/changes` | query `since` | `notes` changed since then (500 at most; deleted ones as `{ id, deleted: true }`), `since`, `more`; 409 `RESYNC_REQUIRED` after 90+ days away |
| `POST /notes/changes` | `notes`: whole notes (`title` up to 200, `content` up to 20,000 characters, `category`, `folder`?, `tags` up to 20, `pinned`, `favorite`, `checklist` up to 200 `{ id, text, done }`, `createdAt`) or `{ id, deleted: true }`, each with the phone's `updatedAt`; 100 at most | 204 |

A deleted note's text is removed at once; only its id stays, so other phones remove it too. Photos belong in Files,
not inside the text.

### Alarms (synced)

| Endpoint | Body | Answer |
|---|---|---|
| `GET /reminders/changes` | query `since` | `alarms` changed since then (500 at most; deleted ones as `{ id, deleted: true }`), `since`, `more`; 409 `RESYNC_REQUIRED` after 90+ days away |
| `POST /reminders/changes` | `alarms`: whole alarms (`time` `HH:mm`, `label` up to 60, `days` 0–6 with Sunday 0 and none for once, `enabled`, `snoozeMinutes` 20–30) or `{ id, deleted: true }`, each with the phone's `updatedAt`; 100 at most | 204 |

### Finance (synced)

Amounts are whole santim (1 ETB = 100 santim), never decimals. Dates are Gregorian; a budget's `month` is `YYYY-MM`.

| Endpoint | Body | Answer |
|---|---|---|
| `GET /finance/changes` | query `since` | `transactions`, `loans`, `payments`, `budgets` changed since then (500 at most; deleted ones as `{ id, deleted: true }`), `categories` (`{ income, expense, updatedAt }`, or `null` when unchanged), `since`, `more`; 409 `RESYNC_REQUIRED` after 90+ days away |
| `POST /finance/changes` | `transactions` (`type` income/expense, `amount`, `category`, `date`, `description`, `note`?, `method` cash/bank/mobile/other), `loans` (`direction` lent/borrowed, `person`, `contact`?, `amount`, `date`, `dueDate`?, `method`, `note`?), `payments` (`loanId`, `amount`, `date`, `method`, `note`?), `budgets` (`category`, `amount`, `month`, `type` progressive/oneTime): whole records or `{ id, deleted: true }`, each with the phone's `updatedAt`; `categories`: `{ income, expense, updatedAt }`, 50 names each; 100 changes at most | 204; 413 `TOO_MANY_CHANGES` above 100 |

Each loan payment is its own record, so payments added on two phones are both kept. A deleted loan takes its
payments with it; a payment for a deleted or someone else's loan is ignored.

### Food (synced)

The built-in food catalog lives in the app; the server keeps the user's own foods, meal plan and favourites.

| Endpoint | Body | Answer |
|---|---|---|
| `GET /food/changes` | query `since` | `foods` (deleted as `{ id, deleted: true }`), `meals` (deleted as `{ date, slot, deleted: true }`), `favorites` (`{ foodIds, updatedAt }` or `null` when unchanged), `since`, `more`; 409 `RESYNC_REQUIRED` after 90+ days away |
| `POST /food/changes` | `foods`: whole foods (`name`, `description`?, `calories`?, `protein`?, `carbs`?, `fat`?, `prepMinutes`?, `slots`) or `{ id, deleted: true }`; `meals`: one per `date` + `slot` (breakfast/lunch/dinner/snack/drink) with `foodId` (catalog id like `f-shiro` or an own food's id), `time`, `eaten`, `reminder`, or `{ date, slot, deleted: true }`; `favorites`: `{ foodIds, updatedAt }` (200 at most); each with the phone's `updatedAt`; 100 changes at most | 204 |

### Files (synced)

The bytes go straight between the phone and storage (Cloudflare R2; s3mock locally) with short-lived signed links;
the server keeps the list. 25 MB per file, 2 GB per person (uploads in progress count). Set `S3_ENDPOINT`,
`S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`; without them these answer 503 `STORAGE_UNAVAILABLE`.

| Endpoint | Body | Answer |
|---|---|---|
| `POST /files/uploads` | `id` (new uuid), `name`, `type` (content type), `size` (bytes), `folder`?, `createdAt` | `upload`: `{ url, method: 'PUT', headers, expiresInSeconds }` (15 min); asking again for the same unfinished upload gives a fresh link; 409 `FILE_EXISTS`, 413 `STORAGE_FULL`. Unconfirmed uploads are removed after 24 h |
| `POST /files/:id/complete` | after the PUT | the file; 409 `NOT_UPLOADED` (nothing stored yet) or `SIZE_MISMATCH` (stored bytes thrown away, upload again) |
| `GET /files/:id/download` | | `{ url, expiresInSeconds }` (5 min), saved under the file's name |
| `GET /files/changes` | query `since` | `files`: confirmed files (`id`, `name`, `type`, `size`, `folder`, `createdAt`, `updatedAt`) or `{ id, deleted: true }`, `since`, `more`; 409 `RESYNC_REQUIRED` after 90+ days away |
| `POST /files/changes` | `files`: renames and moves `{ id, deleted: false, updatedAt, name, folder? }` or `{ id, deleted: true, updatedAt }` (bytes removed in the background); 100 at most; files are only added by uploading | 204 |

### Password vault (synced)

Encrypted on the phone (PBKDF2-SHA256 from the master password, then AES-256-GCM); the server only stores the
ciphertext and can't open it. One vault per person, saved whole: the newest save wins.

| Endpoint | Body | Answer |
|---|---|---|
| `GET /vault/changes` | query `since` | `vault`: `{ deleted: false, updatedAt, iterations, salt, iv, data }`, `{ deleted: true, updatedAt }` after removal, or `null` when unchanged; `since`, `more` |
| `POST /vault/changes` | `vault`: `{ deleted: false, updatedAt, iterations (100,000–10,000,000), salt (base64, 16–64 bytes), iv (base64, 12 bytes), data (base64, at most 96,000 characters) }`, or `{ deleted: true, updatedAt }` to remove it (the ciphertext is wiped; saving again brings it back) | 204 |

### Invite friends and wallet

Each user shares an invite code. A new user enters it within 7 days of joining, before buying Premium; when they
first buy Premium (either plan, confirmed by Chapa), the inviter earns ETB 50 in their wallet and a `reward`
notification. Once per person invited; renewals don't pay again.

Withdrawals send wallet money through Chapa payouts, whenever `CHAPA_SECRET_KEY` is set. Chapa accepts the same
payout reference twice, so: the money is held in the same transaction as the request, each payout is sent at most
once, and only Chapa's verify answer settles it (a webhook just makes the server ask sooner). A clear refusal or a
verified failure refunds the wallet; no answer within 72 hours goes to `review` for a super admin, never a guess.
Meri pays Chapa's payout fee.

| Endpoint | Body | Answer |
|---|---|---|
| `GET /rewards/ways` | | `ads`, `youtube`, `invites`, `withdrawals`: what super admins have on. The app hides what is off |
| `GET /rewards/invite` | | `code` (7 characters, made on first ask), `rewardSantim` (5000), `invited`, `rewarded` |
| `GET /rewards/youtube` | | `available`, `rewardSantim` (for each channel), `earnedSantim`, `channels`: `id`, `name`, `handle` and `imageUrl` (from YouTube, at the first check, then weekly; null before that), `url`, `status`, `email`, `earnedSantim` |
| `POST /rewards/youtube/start` | `channelId` | `authUrl`: Google's sign-in, with any Google account. Google confirms the account and the subscription, then the reward is paid **once for each user and channel**, whatever account is used, and once for each Google account and channel. 409 `YOUTUBE_ALREADY_REWARDED`, 404 `CHANNEL_NOT_FOUND` |
| `GET /admin/youtube-channels` | (super admin) | `items`: every channel with `verified`, how many users were paid |
| `PUT /admin/youtube-channels/:id` | (super admin) `name`, `active`, `position` | adds or changes a channel (`:id` starts with UC). Turn it off with `active: false`; audited |
| `GET /admin/youtube-channels/:id/subscribers` | (super admin) | `items`: latest 500 `userId`, `email`, `rewardSantim`, `rewardedAt` |
| `POST /rewards/invitation` | `code` (any case) | 204; 404 `INVITE_NOT_FOUND`, 400 `OWN_INVITE`, 409 `ALREADY_INVITED` or `INVITE_TOO_LATE` |
| `GET /wallet` | | `balanceSantim`, `entries`: latest 50 (`id`, `kind`: `invite_reward`, `withdrawal`, `withdrawal_refund`; `amountSantim`, `createdAt`) |
| `GET /wallet/banks` | | `items`: `code`, `name`, `mobileMoney`, `accountLength` (telebirr, M-Pesa, CBE Birr, banks); 503 `WITHDRAWALS_UNAVAILABLE` |
| `POST /wallet/withdrawals` | `amountSantim` (ETB 50 – 10,000), `bankCode`, `accountNumber` (digits, the bank's length; telebirr 09…), `accountName`, `confirmToken` (POST /auth/confirm) | 201 the withdrawal; 409 `INSUFFICIENT_BALANCE` or `WITHDRAWAL_IN_PROGRESS` (one at a time), 429 `TOO_MANY_WITHDRAWALS` (3 a day), 403 `CONFIRM_AGAIN` |
| `GET /wallet/withdrawals` | | `items`: latest 50 (`id`, `amountSantim`, `bankName`, `account` (last 4 digits), `status`: `processing`/`paid`/`failed`, `createdAt`, `settledAt`) |
| `GET /admin/withdrawals` | (super admin) query `status` (`review` for the ones to check) | `items`: latest 50 with the full account |
| `POST /admin/withdrawals/:id/resolve` | `outcome` (`paid` or `failed`: refunds), `reason`; check Chapa's dashboard first | the withdrawal; 409 `WITHDRAWAL_SETTLED`; audited |

### Meri Assistant (Google Gemini)

Only this server talks to Google: the key never goes in the app. The server answers with words and **actions**; the phone
checks and runs them at once on its own data, lists them with Undo, and asks first only before deleting (`assistant_actions.dart`; the same names and arguments are in
`src/modules/ai/constants/actions.ts`). Saved passwords are never sent, and no question or answer is stored or logged: only
a count with the tokens used (`AiUsage`).

| Endpoint | Body | Answer |
|---|---|---|
| `GET /assistant/usage` | | `enabled`, `premium`, `period` (`total`, `day` or `month`), `limit`, `used`, `remaining` |
| `POST /assistant/chat` | `messages` (last 20, ending with the user's), `context` (app data), `today`, `now`, `language`, `voice` | `reply`, `actions` (`name`, `args`), `usage`. One question |
| `POST /assistant/transcribe` | multipart: `audio` (M4A, 1 MB), `phrases` (one a line) | `text`, empty if nothing clear was said. Not a question; 60 a day |
| `POST /assistant/notes` | `action` (`summarize`, `improve`, `continue`, `checklist`, `title`, `ask`), `title`, `content`, `question` | `text`, `usage`. One question |

Free users have 5 questions in total, Premium users 10 a day. Super admins change this, set a monthly limit, or turn the
assistant off in `PATCH /admin/settings`: `aiEnabled`, `aiFreeAsks`, `aiPremiumPerDay`, `aiPremiumPerMonth` (null: none).
A failed answer isn't counted. Errors: `AI_LIMIT_REACHED`, `AI_UNAVAILABLE` (no key, refused, or off), `AI_BUSY` (Google is
down or over its rate limit), `AI_NO_ANSWER`, `AI_TOO_LONG`, `AUDIO_INVALID`.

Set `GEMINI_API_KEY` (and `GEMINI_MODEL`, default `gemini-3.5-flash-lite`). **Use a paid-tier key for real users:** a free-tier
key allows 15 requests a minute for everyone together, and Google may use what is sent to improve its products.

### Courses

Super admins write short courses as ordered steps; app users see published ones and mark steps done.

| Endpoint | Body | Answer |
|---|---|---|
| `GET /courses` | | `items`: published courses (`id`, `title`, `summary`, `steps`, `done`: steps this user finished) |
| `GET /courses/:id` | | `id`, `title`, `summary`, `steps` (`id`, `title`, `body`, `done`); 404 if unpublished |
| `POST /courses/:id/steps/:stepId/done` | | 204 (twice is fine) |
| `GET /admin/courses` | (super admin) | `items`: every course with `published` and `steps` count |
| `POST /admin/courses` | `title`, `summary`, `published`, `steps` (1–50 of `{ title, body }`) | 201 the course with its steps; audited |
| `GET /admin/courses/:id` | (super admin) | the course with its steps |
| `PUT /admin/courses/:id` | as POST; a step sent with its `id` keeps it and everyone's progress, steps left out are removed | the course; 400 `UNKNOWN_STEP`; audited |
| `DELETE /admin/courses/:id` | (super admin) | 204, with its steps and progress; audited |

### Premium

Plans and prices are set by the server. Payment is only through Chapa (next step); a payment adds its plan's time
after the current Premium ends, or from now, so paying early never loses a day.

| Endpoint | Body | Answer |
|---|---|---|
| `GET /subscriptions/plans` | (public) | `items`: `id` (`SIX_MONTHS`, `ONE_YEAR`), `months`, `priceEtb` (380, 600) |
| `GET /subscriptions/me` | | `premium`, `premiumUntil` (or null), `periods` (newest 20: `plan`, `startsAt`, `endsAt`) |

### Payments (Chapa)

| Endpoint | Body | Answer |
|---|---|---|
| `POST /payments/checkout` | `plan` (`SIX_MONTHS`, `ONE_YEAR`) | 201 `paymentId`, `checkoutUrl` (Chapa's payment page: telebirr, CBE Birr, M-Pesa, cards). 5 an hour; 502 `PAYMENT_PROVIDER_FAILED`; 503 `PAYMENTS_UNAVAILABLE` without a key |
| `GET /payments/:id` | | `id`, `plan`, `amountEtb`, `status` (`pending`, `paid`, `failed`), `createdAt`, `settledAt`; a pending payment is confirmed with Chapa first |
| `POST /payments/chapa/webhook` | (Chapa only, signed) | 200; 401 `INVALID_SIGNATURE` |

A payment counts only when Chapa's verify API confirms it for the exact amount, in ETB, in this server's mode (test
key → test payments only). The webhook, the app checking, and a job every 10 minutes are only reasons to ask; the
first confirmation marks it paid and adds the Premium time in one transaction. Unpaid after 24 hours, it fails.
Chapa dashboard → Webhooks: URL `https://<api host>/api/v1/payments/chapa/webhook`, secret hash in `CHAPA_WEBHOOK_SECRET`.

Super admins (audited):

| Endpoint | Body | Answer |
|---|---|---|
| `GET /admin/payments` | query `status`, `userId`, `cursor` | `items` (50, newest first: `id`, `userId`, `plan`, `amountEtb`, `status`, `chapaRef`, `createdAt`, `settledAt`), `nextCursor` |
| `GET /admin/users/:id/premium` | | `premium`, `premiumUntil`, `periods` |
| `POST /admin/users/:id/premium` | `months` (1–12), `reason` | 201, the period (`plan: null`), added after any Premium the user has; app users only |
| `POST /admin/users/:id/premium/end` | `reason` | 204; Premium stops now (waiting time too), history kept; 409 `NOT_PREMIUM` |

Users get a notification 3 days before Premium ends and when it ends, once per run (renewing starts a new run).

## Operations

| Endpoint | Answer |
|---|---|
| `GET /health` | 200 when the database answers |
| `GET /health/live` | 200 while the process runs (restart only when this fails) |
| `GET /health/ready` | 200, or 503 `DATABASE_DOWN` / `SHUTTING_DOWN` (take it out of the load balancer) |
| `GET /metrics` | Prometheus text, with `Authorization: Bearer <METRICS_TOKEN>`; 404 without it or when unset |

Monitoring setup (Prometheus scrape, alerts, Grafana dashboard) is in [deploy/monitoring](deploy/monitoring/README.md).
Logs are one JSON object per line in production (`LOG_FORMAT=text` to change), each request with its `requestId`.

**Processes.** `node dist/main.js` serves HTTP; `node dist/worker.js` (Docker: `APP_ROLE=worker`) only runs
background jobs. One instance can do both (`RUN_JOBS=true`, the default). To scale, run N APIs with
`RUN_JOBS=false` plus one or more workers; see the comments at the end of `render.yaml`.

**Settings that matter under load** (`.env.example`):

| Variable | Default | Notes |
|---|---|---|
| `DB_POOL_SIZE` | 10 | connections per process; keep `instances × DB_POOL_SIZE` under the database's limit (Neon pooler: use its `-pooler` host) |
| `DB_POOL_TIMEOUT_SECONDS` | 10 | waiting longer for a connection answers 503 `BUSY` with `Retry-After` |
| `ACCESS_CACHE_SECONDS` | 10 | how long a checked session is trusted without asking the database; sign-out, suspension and deletion clear it at once on the instance that did it, other instances within this time |
| `HTTP_REQUEST_TIMEOUT_SECONDS` | 30 | a request taking longer is cut off |
| `METRICS_TOKEN` | unset | at least 24 characters; enables `/metrics` |
| `MAIL_DAILY_LIMIT` | 5000 | emails a day (Addis Ababa date); past it, code requests answer 503 `MAIL_UNAVAILABLE` until tomorrow. Keep it below the mail provider's daily quota |

Shutdown (SIGTERM): readiness turns 503, HTTP stops taking requests, running jobs get up to 20 s (a job cut off
runs again when its 5-minute lease ends), then the database disconnects.

**Measured** (28 Dec 2026, one 4-core laptop running everything: 2 APIs + 1 worker + Postgres in Docker + the load
generator; `test:load:mixed`, 300 people, 200 requests in flight, 60 s, mix of sync pulls/pushes, profile and
notifications): **516 to 582 requests/s, P50 ~0.3 s, P95 ~0.9 s, P99 ~1.4 s, no errors**. The CPU was the limit, so
this is a floor, not a ceiling. One earlier run stalled ~20 s on local disk flushes (Postgres checkpoints in Docker on
this laptop) and returned 13 `BUSY`. 1,000 requests/s needs real hosting: at least 2–3 paid API instances, a worker
and a paid Postgres with a pooler. Free Render/Neon will not reach it.

**Failure drills that pass:** database cut off (readiness 503, liveness 200, requests 503 in ~15 ms, recovered on
its own in under 0.1 s), a worker killed mid-job (the job runs again after its lease, once), a job failing then
succeeding (backoff 10 s, 20 s, 40 s…), a worker killed while sending a payout (never sent twice, settled by
Chapa's verify), shutdown with a hung job (gives up after 20 s).

**Known limits:** throttling (600 requests/min per IP) is counted per instance; the daily email counter is one row; there is no rotation path yet for `APP_SECRET` or
`HASH_PEPPER` (changing either signs everyone out / invalidates PINs).
Email sign-in: codes are limited per address (one a minute, 5 an hour) but anyone can ask for codes to many
addresses, which spends the mail provider's daily quota; and anyone who knows an email can lock its PIN with 5 wrong
guesses (the owner resets it with an emailed code). Watch `mail.send` jobs and the provider's dashboard.

## Errors

Every error is `{ "error": { "code", "message", "fields"?, "requestId" } }`. Apps branch on `code`;
`fields` maps a field name to the message to show under it.
