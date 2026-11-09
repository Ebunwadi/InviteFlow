# Sprint 2 — Acceptance checklist

## Required
- [ ] CI is green: Prisma generate, PostgreSQL migrations, typecheck, lint, unit tests, DB integration test, build.
- [ ] User A can create a draft event, edit title/description/type/timezone/capacity, delete a draft.
- [ ] User A can add, edit and delete at least two sessions with different start times and venues.
- [ ] User B cannot list, read, edit, publish or remove User A's event or sessions (HTTP 404 where appropriate).
- [ ] User cannot publish an event without a session.
- [ ] Session end before session start and invalid IANA timezone are rejected with 400.
- [ ] Publish records published status and time; previously editable controls become read-only.
- [ ] Published event cannot be modified or deleted; archive transitions it to ARCHIVED.
- [ ] Refresh and sign out/sign in: saved events and sessions persist.
- [ ] No existing Sprint 1 registration, login, dashboard or logout regression.

## Before public beta (not Sprint 2)
- [ ] Add event-zone local-time picker and DST fold/gap handling.
- [ ] Lock row or use serializable transaction for concurrent publish/edit operations.
- [ ] Add HTTP end-to-end integration tests and accessibility checks.
