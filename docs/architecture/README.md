# Meri API architecture

A **modular monolith** (NestJS + Prisma + Postgres). `core/` is infrastructure; every folder in
`modules/` is one business area that talks to the others only through the services it exports.
The app is offline-first: the phone changes data and syncs it; feature modules **validate** what is
synced and **read** it, they never write it.

## How a synced record is checked

```
app ──POST /sync/push──▶ SyncService.push
                            │  for each record: CollectionRegistry.check()
                            │     ├─ unknown collection  → invalid
                            │     ├─ key / size / schema  → invalid (reason returned)
                            │     └─ ok → saved (last writer wins)
                            ▼
              { accepted, rejected (older than server), invalid, head }
```

Each feature module registers its collections (`*.collections.ts`) on startup and reads its data with
`SyncService.live(userId, collection)`. A bad record is refused on its own, so it can never reach the
user's other devices (the app parses enums strictly and would crash on an unknown value).

| Collection | Owner module |
|---|---|
| habits, challenges | productivity/habits |
| tasks | productivity/tasks |
| reviews | productivity/plans |
| notes | productivity/notes |
| transactions, loans, budgets, meta/categories | personal/finance |
| foods, mealPlan, water | personal/food |
| memories | personal/memory |
| meta/vault (encrypted envelope only, zero-knowledge) | personal/vault |
| contacts | personal/contacts |
| files (metadata) | storage/files |
| meta/settings, meta/favoriteQuotes, meta/accountCreatedAt, notifications, clothes, outfitWeek | synchronization (app-wide) |

## Folder structure

✅ built · ⏳ planned (created when the feature is built)

```
src/
  main.ts ✅            main.worker.ts ⏳        app.module.ts ✅
  core/       config ✅ database ✅ storage ✅ mail ✅ · redis ⏳ queue ⏳ logging ⏳ monitoring ⏳ security ⏳
  common/     decorators ✅ guards ✅ filters ✅ pipes ✅ middleware ✅ dto ✅ utils ✅ · interceptors ⏳ enums ⏳
  modules/
    identity/         auth ✅ · users ⏳ sessions ⏳ devices ⏳ permissions ⏳
    synchronization/  sync ✅ handlers ✅ · conflicts ⏳ tombstones ⏳ cursors ⏳
    assistant/        orchestration ✅ providers/gemini ✅ tools ✅ · conversations ⏳ messages ⏳ context ⏳
                      voice ⏳ knowledge ⏳ recommendations ⏳ usage ⏳ safety ⏳ tools/{web-search,job-search,earning-search,research} ⏳
    productivity/     habits ✅ tasks ✅ plans ✅ notes ✅ · reminders ⏳
    personal/         finance ✅ food ✅ memory ✅ vault ✅ contacts ✅ · health ⏳
    storage/          files ✅ · uploads ⏳ attachments ⏳
    earning/          ads ⏳ invitations ⏳ youtube ⏳
    finance/          subscriptions ✅ · wallet ⏳ transactions ⏳ plans ⏳
    communication/    notifications ✅ · push ⏳ email ⏳ in-app ⏳
    administration/   users ✅ audit ✅ · dashboard ⏳ earning ⏳ billing ⏳ moderation ⏳ system ⏳
  jobs/ ⏳            assistant earning finance notifications email synchronization cleanup account
  health/ ✅
prisma/   schema.prisma migrations/ seed/ ✅ · scripts ⏳
test/     unit ✅ e2e ✅ fixtures ✅ · integration ⏳ load ⏳
deploy/ ⏳  docs/ ✅
```

Note: `personal/finance` is the user's own budgeting data (from the app); `modules/finance` is Meri's
billing (Premium subscriptions, later the wallet and payouts).

## Tests
- `npm test`: unit tests, including `collections.test.ts`, which checks that every record the real app
  produces (`test/fixtures/app-records.json`, exported from `mobile_app`) passes the rules.
- `npm run test:e2e`: against a running local API (`API_URL`, default `http://localhost:4000/api/v1`).
