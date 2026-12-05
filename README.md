# InviteFlow

**Beautiful invitations. Meaningful celebrations.**

InviteFlow is an event invitation and RSVP platform built as a TypeScript
monorepo: **Next.js 16** frontend, **NestJS 11** API, **Prisma 7** and
**PostgreSQL**.

**Project status:** Sprints 1–20 merged; post-Sprint 20 acceptance fixes under review. This repository is **not certified for public launch**. Complete `docs/COMPLETE-E2E-MANUAL-TEST-PLAN.md` before a real event. Real Twilio delivery and automatic Resend REVIEW recovery are disabled by default.

## Features

- Organiser registration, login, and sliding HttpOnly server-side sessions.
- Sprint 9 adds email verification, secure password recovery and account-email queueing.
- Sprint 10 adds event-specific email templates with safe variables, curated layouts, previews and versioned guest invitation emails.
- Sprint 11 adds verified guest reminders/updates opt-in and self-service unsubscribe; Sprint 15 adds scheduled delivery.
- Sprint 12 adds email-first co-organiser and supervisor roles with secure onboarding and revocation.
- Sprint 13 adds guest QR/special-code passes, role-scoped scanning, individual entry and audited corrections.
- Sprint 14 adds verified, opted-in scheduled 48-hour QR entry pass emails containing a real PNG and backup special code.
- Sprint 15 adds organiser-scheduled reminder and event-update campaigns, consent-checked delivery, cancellations and live status.
- Sprint 16 adds independently verified guest phone opt-in and provider-gated SMS/WhatsApp 48-hour entry-pass link delivery.
- Sprint 17 adds signed phone-provider callbacks, delivery receipts and STOP/START cross-event suppression.
- Sprint 18 adds searchable/filtered guest lists, duplicate review, bulk link generation, session seating plans, custom RSVP questions and CSV exports.
- Sprint 19 adds an organiser-only delivery health dashboard, controlled retry for definitively failed invitation emails, contact-free emergency paper roll call, operational CSV exports and mobile/desktop design previews.
- Sprint 20 adds encrypted offline QR-code scanning and later server-verification sync, a bounded free-position drag-and-drop invitation studio, and opt-in Resend-idempotent recovery for uncertain emails.
- **Every outgoing email type is configurable:** guest confirmation/welcome in the event studio; verification/reset in the account email studio. To prevent automatic email-link scanners from consuming tokens, confirmation requires a deliberate button click after opening the email link.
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

For Sprint 9, generate an additional independent signing secret and set
`ACCOUNT_ACTION_SECRET` in `apps/api/.env`. See
`docs/SPRINT-09-WALKTHROUGH.md` for the password-recovery and verification flows.

Preview **never sends real mail** (including recovery messages). Resend
requires provider credentials and a public HTTPS origin. Sprint 9 supports
**test-only personal Gmail SMTP** with `http://localhost:3000` links when
`NODE_ENV=development`. No tunnel is needed if the sender and recipient inboxes
are accessed on the same laptop. See `docs/SPRINT-09-WALKTHROUGH.md`.
Gmail mode is disabled in production.

Sprint 10 shows three built-in email types (Invitation, Reminder, Event Update)
and permits creating **independent custom email templates** as extra top-level
cards beside them, not nested beneath a preset. Organisers can rename, edit,
preview and delete their custom templates. Ad-hoc custom email sending is not
yet enabled. Existing workflow-linked alternative designs can still be activated;
new invitation emails use the active Invitation design. The delivery page automatically refreshes email
status every two seconds while pending.

Sprint 10: click **Email templates** in an event to edit and preview invitation,
reminder and event-update emails. Saved Invitation designs are used for newly
queued guest invitations. Reminder and update sending is implemented in Sprint 15.
See `docs/SPRINT-10-WALKTHROUGH.md`.

Sprint 11: attending guests can optionally enter an email address for reminders
and updates on the invitation page. The mailbox must be confirmed before
activation. A welcome email includes the RSVP link and a no-login unsubscribe.
Existing Gmail localhost testing continues to work; no new secrets are required.
See `docs/SPRINT-11-WALKTHROUGH.md`.

Sprint 12: **Event team** can invite anyone by email, even without a
registered InviteFlow account. InviteFlow creates a locked pending account,
queues a configurable team invitation email, and the recipient chooses their
name and password before accepting. Existing users sign in and accept;
supervisors only see the read-only invited/accepted guest roster.
See `docs/SPRINT-12-WALKTHROUGH.md`.

Sprint 13: guests see session-specific QR and fallback codes within 48 hours
of the event session. Organisers, co-organisers and supervisors use **Gate
check-in** to admit individuals and reject duplicate entries. Managers can
reverse mistaken scans with audited reasons. See
`docs/SPRINT-13-WALKTHROUGH.md`.

Sprint 14: a durable worker automatically emails a **real QR PNG**, backup
special code and accepted attendees, once each accepted session enters its
final 48 hours. Automatic delivery requires a **verified, opted-in reminder
email**; unverified contact addresses are never used. Organisers can edit the
new **Guest QR entry pass** email template and review live delivery status in
Gate check-in. Automatic SMS and WhatsApp QR sending is **not enabled**;
verified phone onboarding and provider compliance remain necessary. See
`docs/SPRINT-14-WALKTHROUGH.md`.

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
- `docs/SPRINT-09-WALKTHROUGH.md`: account verification and password recovery.
- `docs/SPRINT-10-WALKTHROUGH.md`: per-event email template editing, safe variables, previews and delivery.
- `docs/SPRINT-11-WALKTHROUGH.md`: verified guest consent, welcome email and unsubscribe.
- `docs/SPRINT-12-WALKTHROUGH.md`: team invitations, event RBAC and supervisor roster.
- `docs/SPRINT-13-WALKTHROUGH.md`: QR gate passes, fallback codes and individual check-in.
- `docs/SPRINT-14-WALKTHROUGH.md`: automatic 48-hour QR emails, opt-in and Gmail QA.
- `docs/SPRINT-15-WALKTHROUGH.md`: scheduled reminder/update campaigns, consent and QA.
- `docs/SPRINT-16-WALKTHROUGH.md`: verified phone consent and SMS/WhatsApp delivery.
- `docs/SPRINT-17-WALKTHROUGH.md`: signed Twilio callbacks, phone delivery receipts and STOP/START protection.
- `docs/SPRINT-18-WALKTHROUGH.md`: seating, RSVP questions, guest list enhancements and testing.
- `docs/SPRINT-19-WALKTHROUGH.md`: operations, emergency roll call and release feature freeze.
- `docs/RELEASE-ACCEPTANCE-CHECKLIST.md`: top-level release acceptance gates.
- `docs/SPRINT-20-WALKTHROUGH.md`: offline scanner, freeform canvas and Resend retry architecture.
- `docs/COMPLETE-E2E-MANUAL-TEST-PLAN.md`: exact end-to-end manual test cases for all 20 sprints.
- `docs/POST-SPRINT20-ACCEPTANCE-FIXES.md`: the 11 findings and release-test steps, plus Resend webhook setup.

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
- Complete staging and mailbox verification of Sprint 9 email verification and
  password recovery, plus privileged-account access-recovery policy.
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
