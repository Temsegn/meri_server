# Meri API

Backend for the Meri app: accounts, offline-first sync, Meri Assistant (Gemini), Premium subscriptions
and staff tools. NestJS + Prisma + Postgres, with files in Cloudflare R2.

## Run locally

```sh
docker compose up -d --build api     # from the repo root: API + Postgres + S3 mock + Mailpit
npm run typecheck
npm test                             # unit tests
npm run test:e2e                     # against the running API (API_URL, default http://localhost:4000/api/v1)
```

## Layout

- `src/core/`: infrastructure (config, database, storage, mail…)
- `src/common/`: shared decorators, guards, filters, pipes, middleware, DTOs, utils
- `src/modules/`: one folder per business area (identity, synchronization, assistant, productivity, personal, storage, earning, finance, communication, administration)
- `src/jobs/`: background jobs (worker)
- `prisma/`: schema, migrations, seed
- `test/`: unit, integration, e2e, load
- `deploy/`, `docs/`

Empty folders hold a `.gitkeep` until their feature is built. See
[docs/architecture/README.md](docs/architecture/README.md) for how the modules fit together and what is built.
