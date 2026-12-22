# Meri API

NestJS + Prisma + Postgres. Built step by step: each step adds at most five endpoints.

```sh
cp .env.example .env
npm install
npm run db:migrate     # apply migrations to the local database
npm run dev            # http://localhost:4000/api/v1
npm run typecheck
npm test               # unit tests
npm run test:e2e       # builds, then runs the API in-process against the local database
```

## Layout

- `src/core/`: what every request needs (config, database, error shape, validation, request log, rate limit)
- `src/modules/`: one folder per feature: controller (HTTP), service (rules), schemas, module
- `prisma/`: schema and migrations
- `test/unit`, `test/e2e`

## Errors

Every error is `{ "error": { "code", "message", "fields"?, "requestId" } }`. Apps branch on `code`;
`fields` maps a field name to the message to show under it.
