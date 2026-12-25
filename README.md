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
```

Swagger (development only, never in production): http://localhost:4000/api/docs. Request bodies are drawn from the
same Zod schemas that validate them (`@ZodBody(schema)`), so the docs always match.

In Docker, from the repository root: `docker compose up -d --build api` runs the API (container `meriserver`) in
development mode against the compose Postgres, with secrets from `server/.env`. Texts are printed in
`docker logs meriserver`; emails land in Mailpit at http://localhost:8025.

## Layout

```
src/
  main.ts · app.module.ts
  core/        infrastructure, no business rules, never imports modules
               config · database · http · access · security · queue · sms · mail · storage · audit · metrics · health
               sync (shared pull/push mechanics: revisions, last change wins, deletions; no business rules)
  common/      small tools used by 2+ modules, no business rules
               validation · time · money
  modules/     each owns its tables and its business rules
               auth           phone codes, PIN sign-in, sessions and devices, admin sign-in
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
| `POST /auth/phone/code` | `phone` | `expiresInSeconds`, `resendAfterSeconds` (+ `devCode` in development); one a minute, 3 an hour per number |
| `POST /auth/phone/verify` | `phone`, `code` | `proof` (15 min, works once), `registered`, `firstName`, `pinLocked`; `deleted` for a deleted account |
| `POST /auth/register` | `proof`, `name`, `pin`, `device` | `user`, `accessToken`, `refreshToken`, `accessTokenExpiresIn` |
| `POST /auth/sign-in` | `proof`, `pin`, `device` | same as register |
| `POST /auth/refresh` | `refreshToken` | `accessToken`, `refreshToken`, `accessTokenExpiresIn` |
| `POST /auth/pin/reset` | `proof`, `pin`, `device` | same as register; every other device is signed out |
| `POST /auth/restore` | `proof`, `pin`, `device` | a deleted account comes back with its data and a new PIN; same answer as register |
| `POST /auth/sign-out` | (signed in) | 204 |
| `GET /auth/sessions` | (signed in) | `items`: `id`, `device`, `createdAt`, `lastUsedAt`, `current` |
| `POST /auth/sessions/:id/sign-out` | (signed in) | 204 |
| `POST /auth/pin/change` | `currentPin`, `newPin` (signed in) | 204; other devices are signed out |
| `POST /auth/confirm` | `pin` (app users) or `password` (super admins), signed in | `confirmToken` for this device, 5 minutes; asked before sensitive actions |
| `POST /auth/phone/change` | `proof` for the new number, `confirmToken` (signed in) | `user`; the old number gets a text |
| `POST /auth/admin/sign-in` | `email`, `password` | `challenge`, `maskedPhone`; an SMS code goes to the admin's phone |
| `POST /auth/admin/sign-in/verify` | `challenge`, `code`, `device` | `user`, tokens; the session ends after 12 hours |
| `POST /auth/admin/invite` | `name`, `email`, `phone` (super admin) | 201; emails a link (48 hours); inviting an existing admin resets their password |
| `POST /auth/admin/password/forgot` | `email` | 202 always; an admin's email gets a reset link (1 hour, at most 3 an hour), used on the accept page with an SMS code |
| `POST /auth/admin/invite/accept` | `token`, `proof`, `password`, `device` | `user`, tokens |
| `POST /auth/admin/password/change` | `currentPassword`, `newPassword` (super admin) | 204; other sessions are signed out; a wrong current password is 400 `WRONG_PASSWORD` |

The first super admin is created by `npm run db:seed` (production: on container start) from `FIRST_ADMIN_*`.

Every other route needs `Authorization: Bearer <accessToken>`.

### Users

| Endpoint | Body | Answer |
|---|---|---|
| `GET /me` | (signed in) | the profile: `id`, `name`, `phone`, `role`, `email`, `language`, `calendar`, `createdAt` |
| `PATCH /me` | any of `name`, `language` (`en` default, `am`), `calendar` (`gregorian` default, `ethiopian`) | the profile |
| `POST /me/delete` | `confirmToken` (app users) | 204; the account is marked deleted and every device signed out at once; the data stays, and signing up again with the number restores it |

Super admins only; every call is written to the audit log:

| Endpoint | Body | Answer |
|---|---|---|
| `GET /admin/users` | query `search` (a name, or a phone number in any form), `cursor` | `items` (50, newest first: `id`, `name`, `phone`, `createdAt`, `status`), `nextCursor` |
| `GET /admin/users/:id` | | account details and `status` (`active`, `suspended`, `deleted`); never notes, money, files or secrets |
| `POST /admin/users/:id/status` | `status: "suspended"` with `reason`, or `status: "active"` | the account; suspending refuses it at once and ends every session; sign-in shows the reason |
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

Withdrawals send wallet money through Chapa payouts, only when `CHAPA_PAYOUTS_ENABLED=true`. Chapa accepts the same
payout reference twice, so: the money is held in the same transaction as the request, each payout is sent at most
once, and only Chapa's verify answer settles it (a webhook just makes the server ask sooner). A clear refusal or a
verified failure refunds the wallet; no answer within 72 hours goes to `review` for a super admin, never a guess.
Meri pays Chapa's payout fee.

| Endpoint | Body | Answer |
|---|---|---|
| `GET /rewards/invite` | | `code` (7 characters, made on first ask), `rewardSantim` (5000), `invited`, `rewarded` |
| `POST /rewards/invitation` | `code` (any case) | 204; 404 `INVITE_NOT_FOUND`, 400 `OWN_INVITE`, 409 `ALREADY_INVITED` or `INVITE_TOO_LATE` |
| `GET /wallet` | | `balanceSantim`, `entries`: latest 50 (`id`, `kind`: `invite_reward`, `withdrawal`, `withdrawal_refund`; `amountSantim`, `createdAt`) |
| `GET /wallet/banks` | | `items`: `code`, `name`, `mobileMoney`, `accountLength` (telebirr, M-Pesa, CBE Birr, banks); 503 `WITHDRAWALS_UNAVAILABLE` |
| `POST /wallet/withdrawals` | `amountSantim` (ETB 50 – 10,000), `bankCode`, `accountNumber` (digits, the bank's length; telebirr 09…), `accountName`, `confirmToken` (POST /auth/confirm) | 201 the withdrawal; 409 `INSUFFICIENT_BALANCE` or `WITHDRAWAL_IN_PROGRESS` (one at a time), 429 `TOO_MANY_WITHDRAWALS` (3 a day), 403 `CONFIRM_AGAIN` |
| `GET /wallet/withdrawals` | | `items`: latest 50 (`id`, `amountSantim`, `bankName`, `account` (last 4 digits), `status`: `processing`/`paid`/`failed`, `createdAt`, `settledAt`) |
| `GET /admin/withdrawals` | (super admin) query `status` (`review` for the ones to check) | `items`: latest 50 with the full account |
| `POST /admin/withdrawals/:id/resolve` | `outcome` (`paid` or `failed`: refunds), `reason`; check Chapa's dashboard first | the withdrawal; 409 `WITHDRAWAL_SETTLED`; audited |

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
| `POST /admin/users/:id/premium` | `months` (1–12), `reason` | 201, the period (`plan: null`), added after any Premium the user has; app users only |
| `POST /admin/users/:id/premium/end` | `reason` | 204; Premium stops now (waiting time too), history kept; 409 `NOT_PREMIUM` |

Users get a notification 3 days before Premium ends and when it ends, once per run (renewing starts a new run).

## Errors

Every error is `{ "error": { "code", "message", "fields"?, "requestId" } }`. Apps branch on `code`;
`fields` maps a field name to the message to show under it.
