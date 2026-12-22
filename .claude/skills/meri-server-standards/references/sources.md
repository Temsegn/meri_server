# Where the rules come from

Re-check these when a rule seems outdated.

- OWASP API Security Top 10 (2023) — https://owasp.org/www-project-api-security/
- OWASP Password Storage Cheat Sheet (argon2id minimum m=19 MiB, t=2, p=1) —
  https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- Prisma: transactions (keep them short; long ones hurt performance and cause deadlocks) —
  https://www.prisma.io/docs/orm/prisma-client/queries/transactions
- Prisma: connection pool (P2024 pool timeouts) —
  https://www.prisma.io/docs/orm/prisma-client/setup-and-configuration/databases-connections/connection-pool
- Transactional outbox and Postgres queues (at-least-once delivery, idempotent handlers, SKIP LOCKED) —
  https://encore.dev/articles/transactional-outbox-pattern
- Offline-first sync (change logs, cursors, tombstones, last-write-wins and clock skew) —
  https://fastmail.com/blog/offline-sync ,
  https://turso.tech/blog/building-local-first-apps-the-complete-guide-to-offline-first-database-sync ,
  https://dzone.com/articles/offline-first-sync-conflict-resolution
- Zero-downtime Postgres migrations (expand/contract, CREATE INDEX CONCURRENTLY) —
  https://www.bytebase.com/blog/postgres-schema-migration-evolution/ ,
  https://raw.githubusercontent.com/timescale/pg-aiguide/main/skills/postgres-database-migration/SKILL.md
