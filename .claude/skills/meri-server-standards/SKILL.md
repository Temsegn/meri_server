---
name: meri-server-standards
description: Enterprise coding standards for the Meri server (NestJS 11, Prisma, Postgres, Zod) — module ownership, layering, security (OWASP API Top 10), transactions, background jobs, offline sync, migrations, errors and tests. Use this skill whenever you plan, write, change, review or refactor anything under server/ — a new module, endpoint, table, migration, job, event, sync endpoint or test — even when the request just says "implement", "next step", "add an endpoint" or "fix this", and before telling the user that server code is clean or production ready.
---

# Meri server standards

The owner wants code that a strong senior team would sign off on: clean, small, secure, and boring in the good way.
Every rule below exists because breaking it has caused real bugs or breaches in other systems. When a rule doesn't fit
a case, say so and explain the trade-off, instead of quietly bending it.

## 0. How work is done here

- **Plan first.** Show a short plan (tables, endpoints, rules, tests) and wait for the user to confirm. At most
  **5 endpoints per step**; stop after each step.
- **Every field earns its place.** No "might be useful later" columns, options, parameters, helpers or comments. If
  you can't say why a field exists, delete it.
- **Never install a package without asking.** Prefer Node built-ins (`node:crypto`, `fetch`) and what's already in
  `package.json`.
- **Finish a step completely:** typecheck → unit tests → e2e tests → README endpoint table → `prisma migrate deploy` on the
  local `meri` DB → rebuild Docker (`docker compose up -d --build api` from the repo root) →
  `~/.local/bin/graphify update .` → commit as the user (see the commit-authorship memory) → push.
- **Report honestly:** what was built, what was *not* covered by tests, and any open risk.

## 1. Architecture: who owns what

```
core/     infrastructure, no business rules, never imports modules
common/   tiny shared tools (validation, time, money), no business rules
modules/  each owns its tables and its rules
  <name>/<name>.module.ts  controllers/  services/  repositories/  dto/  events/  jobs/  constants/
```

- **A module owns its tables.** Only that module's repositories touch them — no other module reads or writes them,
  not even "just one query". Cross-module foreign keys are avoided for the same reason (store the id, no relation).
- **One job per layer.** Controllers: HTTP only (route, guard, `@ZodBody`/`@ZodQuery`, status code). Services:
  business rules and transactions. Repositories: the only code that calls Prisma for that table.
- **Dependencies go one way.** A module may call another's *exported service* (e.g. notifications → `UsersService`).
  If the other module must *react*, publish an event (`defineEvent` + `EventBus.publish(tx, …)`) and let it subscribe.
  No import cycles, no `forwardRef`.
- **Identity across modules** goes through core abstractions (`SessionValidator`, `IdentityConfirmation`), never by
  importing auth.
- Export the minimum from a module. `@Global()` only for core infrastructure or to share a core abstraction.

## 2. Security (OWASP API Security Top 10, 2023)

Check each new endpoint against these, because they are where real APIs get broken:

1. **Object-level authorization (API1, BOLA)** — the #1 API breach. Every query on user data filters by the caller's
   `userId` *in the WHERE clause*, including updates and deletes (`updateMany({ where: { id, userId } })`). Never
   fetch by id and compare afterwards in code you might forget. Someone else's id answers exactly like a missing
   one (404), so ids can't be probed.
2. **Authentication (API2)** — handled by auth; never add a route that skips the global `AccessGuard` without
   `@Public()` and a reason.
3. **Property-level authorization (API3)** — return fixed Prisma `select` shapes, never whole rows; accept only
   whitelisted fields (Zod drops unknown keys; use `.strict()` where an unknown key should be an error, and never
   spread a request body into a write without a schema). Never let a client set `userId`, `role`, `createdAt`, revisions or money fields.
4. **Resource consumption (API4)** — cap every list (page size), every array in a body (`.max()`), every string
   length, and batch sizes. Rate-limit anything that sends SMS/email/push or costs money.
5. **Function-level authorization (API5)** — admin routes sit in admin controllers with `@SuperAdmin()` on the class.
6. **Sensitive business flows (API6)** — sign-up, codes, resets, payouts: limit per number/account/hour, and make
   them atomic (conditional `UPDATE … WHERE tries < max RETURNING`, advisory locks) so racing requests can't
   double-spend.
7. **SSRF (API7)** — never fetch a URL a user supplied.
8. **Misconfiguration (API8)** — Swagger only in development; errors never leak stack traces, SQL, or secrets.
9. **Inventory (API9)** — every endpoint appears in the README table and in Swagger.
10. **Unsafe consumption (API10)** — validate third-party answers (AfroMessage, Firebase) with Zod, set timeouts
    (`AbortSignal.timeout`), and treat "200 with an error body" as a failure.

**Secrets:** argon2id with the pepper for PINs/passwords (OWASP minimum m=19 MiB, t=2, p=1); one signing key per token
purpose; secrets only in `.env`/secret files, never in git, logs, errors or chat. Never print `.env` values.
**Audit:** every super-admin read of user data and every admin change is written with `AuditService.record` *in the
same transaction* as the change.

## 3. Data, transactions and concurrency

- **Short transactions.** A transaction holds a pooled connection; slow work inside one starves the pool and invites
  deadlocks. Never call HTTP/SMS/push inside a transaction — queue a job instead.
- **Pass `db: Db` down.** Repositories accept the client or a transaction so the *service* decides what is atomic.
- **Race-proof by construction**, not by "check then write": unique constraints, conditional updates, `lock(tx, key)`
  advisory locks for invariants like "never remove the last admin". Map `P2002` to a clear domain error.
- **Soft delete is the account rule** (`deletedAt`); user data stays until the purge policy says otherwise.
- **Indexes for the queries you actually run** (`@@index([userId, createdAt])` for lists). Paginate with a cursor
  (`id` + stable `orderBy`), not offsets.
- **Money:** integer minor units (santim) or `Decimal`, never floats.
- **Dates are always Gregorian in the database and the API.** A calendar day is a Postgres `date` validated with
  `daySchema` (`YYYY-MM-DD`, real days only); a moment is a UTC timestamp. The Ethiopian calendar (`User.calendar`) is
  for display only: the phone converts when it shows or reads a date. Never store Ethiopian dates, month numbers or
  calendar-specific text, so sorting, ranges and streaks stay correct for everyone.

## 4. Background work (Postgres job queue — no Redis)

- Write the job in the **same transaction** as the change it belongs to (`jobs.add(type, payload, { tx })`): either
  both exist or neither — the transactional-outbox pattern.
- Delivery is **at least once**, so every handler must be **idempotent**: re-running it must not double-send or
  double-count. Use a guard the handler can check (a cursor that only moves forward, a `finishedAt`, a unique key).
- Throw to retry (network, 429, 5xx); return quietly for permanent outcomes (record gone, token dead).
- Fan-out work goes in batches (≈500) with each batch queueing the next inside its transaction.
- Payloads carry ids and the minimum data; re-read state that may have changed.

## 5. Offline sync (data modules: habits, tasks, notes, finance…)

The app works offline, so data modules expose **pull** (`GET /<module>/changes?since=`) and **push**
(`POST /<module>/changes`), built on `core/sync`:

- Ids are UUIDs made on the phone; the server checks ownership before accepting one.
- Each change gets a server revision; pushes for one user are serialized (advisory lock) so a pull never skips a
  revision committed late.
- Conflicts: last change wins by the device's `updatedAt`, with future times capped at server time (clock skew must
  not let a device win forever). Keep records small (e.g. one row per habit per day) so edits on two phones rarely
  touch the same record.
- Deletes are **tombstones** (`deletedAt`), pruned after the retention window; a cursor older than that gets
  `RESYNC_REQUIRED`.
- Cap changes per request and per page; return `more: true` instead of huge answers.

## 6. Migrations (Prisma + Postgres, zero downtime)

- Generate with `prisma migrate diff --from-schema-datasource … --to-schema-datamodel … --script` and **read the SQL**
  before applying. Never `migrate reset`, never edit an applied migration.
- **Expand → migrate → contract:** add the new column/table, copy data, switch code, drop the old one in a later
  migration. Never drop data in the same step that creates its replacement.
- New columns are nullable or have a constant default (no table rewrite). Big-table indexes: `CREATE INDEX
  CONCURRENTLY` in its own migration (it can't run inside a transaction).

## 7. HTTP and errors

- Validate every input with Zod via `@ZodBody` / `@ZodQuery` / `ZodPipe` (they also document Swagger).
- One error shape: `{ error: { code, message, fields?, requestId } }`. Each module has `constants/<name>.errors.ts`
  with factories (`AppError(status, 'CODE', 'Human message')`). Codes are stable UPPER_SNAKE; messages are short,
  plain, and say what to do.
- Status codes mean something: 201 created, 202 queued, 204 nothing to return, 400 bad input, 401 not signed in,
  403 not allowed / confirm again, 404 not found (also for "not yours"), 409 conflict, 413 too large, 429 slow down.

## 8. Code style

- Names say what things are in the domain (`signOutOthers`, `appUserIds`), not how (`handleData`, `processItems`).
- Small functions; early returns; no dead code, no commented-out code, no TODOs left behind.
- One short doc comment on each class and non-obvious method saying **why**, not what. No comments restating code.
- Constants and limits live in `constants/`, not as magic numbers in services.
- Types come from Zod (`z.infer`) and Prisma; no `any`, no non-null `!` without a reason.

## 9. Tests

- Unit tests for pure logic and third-party adapters (fake `fetch`), in `test/unit`.
- E2E tests (`test/e2e/<module>/`) for every endpoint: the happy path, validation, someone else's data (404),
  wrong role (403), limits, and every race the code claims to prevent. Spy on outside services via `provider()`.
- E2E runs against the compiled app: rebuild (`npm run test:e2e` does) before trusting a single-file rerun.
- Never write test data to production (https://meri-server.onrender.com). Local Docker only.

## Before saying "done"

Run through the checklist in `references/review-checklist.md`; for where these rules come from, see
`references/sources.md`.
