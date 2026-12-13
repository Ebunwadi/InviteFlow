# InviteFlow

**Beautiful invitations. Meaningful celebrations.**

InviteFlow is a full-stack event invitation and guest-management platform. Organisers can design and publish personalised invitations, invite guests privately, collect RSVPs, manage seating and communications, and check guests in at the venue.

Built with **Next.js 16**, **NestJS 11**, **TypeScript**, **Prisma 7**, and **PostgreSQL 16**.

> **Release status:** The application is a production candidate, not a certified public deployment. Automated tests and container smoke checks are part of CI; a real HTTPS staging deployment, provider tests, security/privacy review, and a database restore rehearsal are required before onboarding real events. SMS/WhatsApp sending and automatic recovery of uncertain Resend sends are disabled by default.

## What InviteFlow does

### Events and invitations

- Create and manage multiple events with time zones, venues, sessions, RSVP deadlines, capacities, and publication states.
- Choose built-in invitation themes or build custom designs with drag-and-drop text, images, resizing, layering, rotation, and undo/redo.
- Upload supported photos up to **10 MB**; the editor compresses them before saving (up to **350 KB** per stored image, up to six images per design).
- Save drafts, publish immutable invitation versions, and issue private links associated with the correct published version.
- Revoke or reissue guest invitations without making guests create an InviteFlow account.

### Guest experience and planning

- Organise individual guests and families, named seats, plus-ones, eligible sessions, and CSV guest imports.
- Search, filter, review possible duplicates, and browse guest lists in pages.
- Collect individual attendance decisions, session choices, and configurable RSVP answers, including optional dietary or accessibility requests.
- Enforce capacity limits, RSVP deadlines, revision checks, and idempotent submissions.
- Plan seating by session and export authorised seating, RSVP, and analytics reports.

### Event teams and admission

- Invite co-organisers and supervisors, including people without existing accounts, with role-scoped permissions.
- Generate per-session QR passes and fallback special codes for confirmed attendees.
- Check in individuals, block duplicate admissions, and audit authorised corrections.
- Print an emergency roll call or prepare an encrypted offline gate roster for temporary network outages.
- **Offline scans are provisional:** the server must verify each admission after reconnection. Offline devices cannot guarantee cross-device duplicate detection or live revocation awareness.

### Email and notifications

- Use event-specific templates for personal invitations, guest confirmation/welcome messages, reminders, updates, and entry-pass emails.
- Send consent-aware scheduled communications; show queued, accepted, failed, and uncertain statuses in an event-wide delivery journal.
- Integrate with **Resend** for production email. Signed delivery webhooks can report acceptance by the recipient's mail server; this is **not** evidence that the guest read the email.
- Keep account verification and password-recovery messages **platform-managed**. Organisers cannot edit security emails.
- Optionally enable verified SMS/WhatsApp entry-pass notifications through Twilio after configuration, consent, and provider testing.

## Technology and repository structure

| Component | Technology | Purpose |
| --- | --- | --- |
| Web | Next.js 16, React, TypeScript | Organiser dashboard, public guest invitations, visual design, admission screens |
| API | NestJS 11, TypeScript | Authentication, event/guest workflows, permissions, check-in, webhook endpoints |
| Database | PostgreSQL 16, Prisma 7 | Application data, encrypted-credential metadata, RSVP history, delivery queues |
| Background processing | Database-backed jobs in NestJS | Account and event emails, campaigns, scheduled passes, optional phone notifications |
| Containers | Docker, Docker Compose | Reproducible builds, API/web runtime, one-shot production migrations |
| CI | GitHub Actions | Type checking, linting, tests, PostgreSQL integration and Docker smoke builds |

\`\`\`text
apps/
  api/               NestJS API, Prisma schema and migrations
  web/               Next.js application and public guest pages
packages/
  shared-types/      Shared workspace types
deploy/
  Dockerfile         Multi-stage API and web container build
compose.production.yml
docker-compose.yml   Local development PostgreSQL only
docs/                Architecture decisions, acceptance tests and operations notes
\`\`\`

### Request flow

\`\`\`text
Browser
  |
  | HTTPS (single public origin)
  v
Reverse proxy / TLS
  |
  v
Next.js web :3000
  |
  | same-origin /api/v1/* rewrite
  v
NestJS API :8001 (private network)
  |
  +----> Managed PostgreSQL (Prisma, TLS)
  |
  +----> Resend and optional Twilio
  |
  +----> Database-backed background jobs
\`\`\`

The browser does not need direct access to the NestJS port or the PostgreSQL database. The internal Next.js API rewrite target is set through \`API_INTERNAL_URL\` **at build time**.

## Local development

### Requirements

- Node.js **22.12+** and npm (see \`.nvmrc\`)
- Docker Engine or Docker Desktop with Compose

From the repository root:

\`\`\`bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.local.example apps/web/.env.local
npm ci
npm run db:up
npm run db:generate
npm run db:migrate
npm run dev
\`\`\`

On Windows PowerShell, use \`Copy-Item\` instead of \`cp\`. For local development, replace the placeholder signing secrets in \`apps/api/.env\` with your own values.

| Local endpoint | URL |
| --- | --- |
| Web app | http://localhost:3000 |
| API | http://localhost:8001/api/v1 |
| Liveness | http://localhost:8001/api/v1/health/live |
| Database readiness | http://localhost:8001/api/v1/health/ready |

The development Compose file starts **PostgreSQL only**. Do not use its example database password for a production deployment.

### Useful commands

\`\`\`bash
npm run dev
npm run typecheck
npm run lint
npm test
npm run test:integration -w @inviteflow/api
npm run build
npm run db:generate
npm run db:migrate
npm run db:studio
npm run db:down
\`\`\`

Integration tests need a reachable test PostgreSQL database. CI provisions a disposable database and runs migrations before its tests.

## Environment configuration

Use \`apps/api/.env.example\` as the local reference. **Never commit secrets or share a production environment file.**

| Variable | Purpose |
| --- | --- |
| \`NODE_ENV\` | \`development\`, \`test\`, or \`production\` |
| \`DATABASE_URL\` | PostgreSQL connection URI; production requires remote PostgreSQL with TLS |
| \`FRONTEND_URL\` | Exact canonical HTTPS browser origin in production |
| \`PUBLIC_WEB_URL\` | Exact canonical HTTPS origin used for guest links and webhooks |
| \`INVITATION_LINK_SECRET\` | Independent random secret for private invitation links |
| \`ACCOUNT_ACTION_SECRET\` | Different random secret for account verification/recovery links |
| \`SESSION_DAYS\`, \`SESSION_MAX_DAYS\` | Idle and absolute session lifetimes |
| \`EMAIL_DELIVERY_MODE\` | \`preview\` (no real sends) or \`resend\` in production; \`gmail\` is development-only |
| \`EMAIL_WORKER_ENABLED\` | Enables database-backed email jobs on the running API instance |
| \`RESEND_API_KEY\`, \`EMAIL_FROM\` | Real email provider key and verified sender address |
| \`RESEND_WEBHOOK_SECRET\` | Secret for signature-verified delivery receipts from Resend |
| \`EMAIL_SAFE_RETRY_ENABLED\` | Opt-in, bounded Resend-only recovery of uncertain email outcomes; default \`false\` |
| \`PHONE_MESSAGING_MODE\`, \`PHONE_WORKER_ENABLED\` | Optional phone features; default \`disabled\` / \`false\` |
| \`TWILIO_*\` | Provider credentials, Verify service, sender and approved template when phone delivery is enabled |
| \`API_INTERNAL_URL\` | Server-side Next.js proxy destination, e.g. \`http://api:8001\` in production Compose |

Generate **two separate** signing secrets with a command like:

\`\`\`bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
\`\`\`

Run it twice, one value for each secret. Keep these stable: rotating the invitation secret can invalidate previously issued guest links.

For safe local email testing, use \`EMAIL_DELIVERY_MODE=preview\`. Preview mode does **not** send real verification, recovery, or guest emails.

## Production deployment

The repository provides a reference **Docker Compose deployment** with a separate one-shot migration service and managed PostgreSQL. A small Linux server with an HTTPS reverse proxy is one option; managed container hosting is another.

### Prepare infrastructure

1. Register a domain and configure DNS.
2. Provision a **managed PostgreSQL** database with TLS, encrypted backups and a tested restore path; use separate staging and production databases.
3. Provision a host for the web and API containers. Expose **only HTTPS** via a reverse proxy; keep ports 3000, 8001 and 5432 off the public internet.
4. Create a production environment file **outside the repository**, e.g. \`/secure/inviteflow.env\`, readable only by administrators.
5. Set distinct secrets, the HTTPS domain values and the database URI (with \`sslmode=require\` or stronger verification where supported).
6. Initially use \`EMAIL_DELIVERY_MODE=preview\`, \`EMAIL_WORKER_ENABLED=false\`, \`EMAIL_SAFE_RETRY_ENABLED=false\`, and \`PHONE_MESSAGING_MODE=disabled\`.

### Build and start

From a checked-out production release on the server:

\`\`\`bash
docker compose --env-file /secure/inviteflow.env -f compose.production.yml config --quiet
docker compose --env-file /secure/inviteflow.env -f compose.production.yml build
docker compose --env-file /secure/inviteflow.env -f compose.production.yml up -d
docker compose --env-file /secure/inviteflow.env -f compose.production.yml ps
\`\`\`

The \`migrate\` service executes \`prisma migrate deploy\` before the API starts. The API readiness check must pass before the web service starts. **Never run \`prisma migrate reset\` against production data.** Review SQL migrations and take a database snapshot before each release that changes the schema.

Terminate TLS at a reverse proxy forwarding to \`127.0.0.1:3000\`. **Do not log complete request URLs** at the proxy: private invitation bearer tokens appear in URL paths such as \`/invite/:token\`.

### Enable real email

Once HTTPS, the sender domain and staging tests are working:

1. Verify your sending domain and configure its recommended DNS records with Resend.
2. Set \`EMAIL_DELIVERY_MODE=resend\`, \`RESEND_API_KEY\`, and \`EMAIL_FROM\`.
3. Register a signed callback at \`https://YOUR_DOMAIN/api/v1/webhooks/resend\` and set \`RESEND_WEBHOOK_SECRET\`.
4. Enable \`EMAIL_WORKER_ENABLED=true\` on **one API instance** and test verification, password reset, invitations, guest opt-in, campaigns and scheduled QR passes.
5. Keep \`EMAIL_SAFE_RETRY_ENABLED=false\` until provider-side idempotency tests pass. Enable phone delivery separately only after Twilio verification, consent and real-device tests.

A provider's \`ACCEPTED\` status is not proof of inbox delivery. A signed \`DELIVERED\` callback means the recipient's mail server accepted the message; it does not prove the recipient saw it.

### Release and operations

- Deploy a reviewed commit or version tag, not an untested local build.
- Run automated tests, snapshot production data before schema changes, deploy, then perform a browser and API smoke test over HTTPS.
- Monitor web/API availability, HTTP failures, database connections, email queue lag, ambiguous delivery outcomes, storage, and backup completion.
- Keep a documented incident response, privacy/retention policy and rollback procedure. Application rollback must remain compatible with already-applied schema migrations.
- Start with **one API replica**: current rate limiting is process-local and background workers live inside the API process. Multi-instance scaling requires deliberate changes to rate limiting and job orchestration.
- Invitations and optional RSVP dietary/accessibility answers contain personal information. Restrict access, retention, exports, and incident logs accordingly.

## Testing and release gates

Before using InviteFlow for a real event:

- Complete [the full end-to-end manual test plan](docs/COMPLETE-E2E-MANUAL-TEST-PLAN.md) and [release acceptance checklist](docs/RELEASE-ACCEPTANCE-CHECKLIST.md) in a dedicated HTTPS staging environment.
- Test two-device offline gate sync, duplicate prevention, revocation, and the actual scanner browser/device combinations.
- Test Resend delivery/bounce callbacks, consent, and every security-email flow with mailboxes you control.
- Restore a real database backup into staging; verify secure cookies, access controls, logs, accessibility and realistic guest loads.
- Keep untested phone integrations **disabled** at launch rather than treating optional features as verified.

## Additional documentation

- [Architecture and production runtime decision](docs/ADR-008-production-runtime-and-deployment.md)
- [Authentication and session design](docs/ADR-001-sessions.md)
- [Event lifecycle](docs/ADR-002-event-lifecycle.md)
- [Invitation publication](docs/ADR-003-invitation-publication.md)
- [Private invitations](docs/ADR-004-private-guest-invitations.md)
- [RSVP transaction design](docs/ADR-005-rsvp-transactions.md)
- [Email delivery queue design](docs/ADR-007-email-delivery-queue.md)
- [Complete end-to-end acceptance plan](docs/COMPLETE-E2E-MANUAL-TEST-PLAN.md)

## License

This is a private project. No open-source license has been granted.
