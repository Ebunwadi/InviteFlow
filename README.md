# InviteFlow

**Beautiful invitations. Meaningful celebrations.**

InviteFlow is an event invitation and RSVP platform built as a TypeScript
monorepo: **Next.js 16** frontend, **NestJS 11** API, **Prisma 7** and
**PostgreSQL**.

**Project status:** Sprints 1–7 merged; Sprint 8 production-readiness work is
under review. This repository is **not certified for public launch**. See
the remaining launch gates below.

## Features

- Organiser registration, login, and sliding HttpOnly server-side sessions.
- Multi-event management: event type, time zone, sessions, venues and publishing.
- Versioned invitation designs and private, revocable invitation URLs.
- Guest-party lists, allocated named seats, plus-ones and CSV import.
- Guest RSVP attendance per named person and eligible event session.
- Event/session capacity and concurrent submission protections, idempotent
  retries and revision-checked edits.
- Organiser response dashboard, activity analytics, owner-only CSV exports and
  audited RSVP corrections.
- Opt-in invitation email queue, preview mode, provider acceptance status and
  safe handling of uncertain delivery results. WhatsApp sharing is manual.

## Development setup

Requirements: Node.js 22.12+ (see `.nvmrc`), npm, Docker + Compose.

From the repository root:

```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.local.example apps/web/.env.local
npm ci
npm run db:up
npm run db:generate
npm run db:migrate
npm run dev
```

On Windows PowerShell, use `Copy-Item` instead of `cp`.

App: http://localhost:3000

API: http://localhost:8001/api/v1

Readiness: http://localhost:8001/api/v1/health/ready

Liveness: http://localhost:8001/api/v1/health/live

For Sprint 7 email testing, add to `apps/api/.env`:

```dotenv
EMAIL_DELIVERY_MODE=preview
EMAIL_WORKER_ENABLED=true
PUBLIC_WEB_URL=http://localhost:3000
```

Preview **never sends real mail**. A real sender needs explicit provider
credentials and a publicly reachable HTTPS invitation origin.

## Common commands

```bash
npm run dev
npm run typecheck
npm run lint
npm test
npm run test:integration -w @inviteflow/api
npm run build
npm run db:generate
npm run db:migrate
```

Integration tests require the local PostgreSQL database. CI uses a disposable
PostgreSQL 16 instance, generates the Prisma client, deploys migrations, runs
typecheck/lint/tests and verifies production builds.

## Architecture

```text
Browser
  |
  v
Next.js (:3000) -- same-origin /api/v1/* proxy --> NestJS (:8001)
    |                                               |
    |                                               v
    |                                        PostgreSQL (Prisma)
    |                                               |
    |                                               v
    |                                          Email job queue
    |                                               |
    |                                               v
    |                                         Email worker (opt-in)
    v
Private guest invitation pages
```

Only hashes of organiser session cookies and invitation bearer credentials
are stored in PostgreSQL. Guests do not need accounts to respond.

## Deployment reference

See:
- `docs/SPRINT-08-DEPLOYMENT-RUNBOOK.md`: first deployment, HTTPS proxy,
  migrations, smoke tests, backups and rollback.
- `docs/ADR-008-production-runtime-and-deployment.md`: deployment choices
  and security trade-offs.
- `deploy/Dockerfile` and `compose.production.yml`: non-root container
  images and a separate one-shot migration service.
- `docs/SPRINT-07-WALKTHROUGH.md`: safe email preview and Resend setup.

Production environment values must be stored **outside Git**. Run
`docker compose --env-file /secure/inviteflow.env -f compose.production.yml
config --quiet` to validate the resolved deployment definition.
Prisma production migrations use `prisma migrate deploy`; never
`migrate reset` in production.

## Release blockers and security

The API uses production-only HTTPS configuration checks, secure
`__Host-` cookies, origin validation, DB readiness checks and privacy-safe
request IDs/logging. These are useful controls, but **not a replacement for
a security review**.

Before inviting real public users or handling personal data at scale:
- Decide and implement organiser email verification and password recovery
  (intentionally deferred in earlier sprints), plus access-recovery policy.
- Test an HTTPS deployment, managed PostgreSQL TLS, encrypted backups and a
  real restore/rollback procedure.
- Confirm GDPR retention/deletion rules for guests, exported CSV files,
  submissions, audit history and email delivery records.
- Put shared, distributed login rate limiting and upstream edge protection
  in place if running multiple API instances.
- Verify sender domain, provider behaviour and signed delivery/bounce webhooks;
  provider **ACCEPTED** does not guarantee inbox **DELIVERED**.
- Add external monitoring/alerts and conduct accessibility, performance and
  penetration testing in the intended hosting environment.

Sprints and design decisions are documented under `docs/`.
