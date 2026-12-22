# Review checklist (run before calling a step done)

**Ownership**
- [ ] The module touches only its own tables; other modules are reached through exported services or events.
- [ ] No import cycle; nothing in `core/` imports a module.

**Security**
- [ ] Every user-data query filters by the caller's `userId` in the WHERE clause (reads, updates, deletes).
- [ ] Someone else's id gets the same 404 as a missing one.
- [ ] Responses use fixed `select` shapes; no secret, hash or internal field leaks.
- [ ] Clients can't set `userId`, `role`, timestamps, revisions or money fields.
- [ ] Every list, body array, string and batch has a maximum.
- [ ] Admin routes have `@SuperAdmin()`, and admin reads/changes are audited in the same transaction.
- [ ] Third-party calls have a timeout, validate the answer, and never log secrets.

**Data**
- [ ] Transactions are short and contain no network calls.
- [ ] Invariants are enforced by constraints, conditional updates or advisory locks — not check-then-write.
- [ ] Lists use a cursor and an index that matches the query.
- [ ] The migration SQL was read; it is additive, or follows expand → migrate → contract.

**Jobs and events**
- [ ] Jobs are added in the same transaction as their change.
- [ ] Handlers are idempotent (safe to run twice); they throw only for retryable failures.

**Code**
- [ ] No unused field, parameter, export, file or comment; no magic numbers outside `constants/`.
- [ ] Errors come from the module's errors file with stable codes.

**Finish**
- [ ] typecheck, unit and e2e tests pass; new behaviour and its races are tested.
- [ ] README endpoint table updated; Swagger shows the routes.
- [ ] Migration applied locally; Docker rebuilt and healthy; graphify updated.
- [ ] Committed as the user and pushed; the report lists what isn't tested and any open risk.
