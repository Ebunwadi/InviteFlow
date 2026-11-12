# Sprint 8 — Deployment, validation and operations runbook

> **Reference deployment, not a production approval.** Keep commercial/public
> access disabled until the pre-launch gate checklist has been completed.

## What changed

- Fail-fast production configuration checks.
- Non-root API/web container build and separate Prisma migration job.
- Liveness and readiness probes; generic DB-down error.
- Privacy-safe, structured HTTP request logging with request IDs.
- Controlled graceful shutdown.
- Deployment and launch-check documentation.

## Local development

Development is unchanged:

```bash
git fetch origin
git switch feature/sprint-08-production-readiness
npm ci
npm run db:up
npm run db:generate
npm run db:migrate
npm run dev
```

API checks:
- `GET http://localhost:8001/api/v1/health/live` → 200 when API running
- `GET http://localhost:8001/api/v1/health/ready` → 200 only when DB responds
- `GET http://localhost:8001/api/v1/health` → legacy readiness alias

## Preparation for the Docker reference deployment

1. Provision managed PostgreSQL and a strong, unique DB password. Restrict
   allowed clients, require TLS (prefer sslmode=verify-full) and schedule encrypted backups and snapshot
   retention. Test restoring a backup into staging.
2. Provision a DNS name such as `inviteflow.example` and an HTTPS reverse
   proxy with a valid certificate and HSTS. Forward incoming requests to
   `127.0.0.1:3000`. **Disable or redact full request URLs** in the reverse
   proxy and load-balancer access logs, especially `/invite/:token`.
   Do **not** expose the NestJS API or database publicly.
3. Copy `deploy/production.env.example` into a protected **outside-repo**
   environment file. Set real values, including a 48-byte random invitation
   signing secret. Restrict file permissions and never commit it.
4. Keep `EMAIL_DELIVERY_MODE=preview` and
   `EMAIL_WORKER_ENABLED=false` until the email provider and legal/security
   checks are complete.
5. From the repository root, verify the resolved deployment config:

```bash
docker compose --env-file /secure/inviteflow.env -f compose.production.yml config --quiet
```

6. Make a database snapshot before a migration. Review migration SQL in the
   release and check whether it is backward compatible. Make sure no other
   deployment runs schema changes concurrently.
7. Build and start:

```bash
docker compose --env-file /secure/inviteflow.env -f compose.production.yml build
docker compose --env-file /secure/inviteflow.env -f compose.production.yml up -d
docker compose --env-file /secure/inviteflow.env -f compose.production.yml ps
```

The one-shot migration service must exit successfully before the API starts;
web waits for the API readiness probe to pass. The frontend's same-origin API
rewrite points to the internal Compose service name `api`.

## Smoke checks after deployment

Use the proxy's HTTPS origin rather than exposing the API container:

1. Load the site over HTTPS; confirm all HTTP traffic redirects to HTTPS.
2. Register/login using a test organiser only in controlled staging. Confirm
   the `__Host-inviteflow_session` cookie is Secure, HttpOnly and SameSite=Lax.
3. Verify `/api/v1/health/live` and `/api/v1/health/ready` return 200 through
   the proxy; stop DB access in a controlled staging test and confirm readiness
   gives HTTP 503 without exposing connection details.
4. Open the dashboard, event, guest, RSVP and analytics flows.
5. In email preview mode, queue a test invitation and see PREVIEWED. No actual
   email should be sent. Do not enable live Resend until domain verified.
6. Review structured API logs. Confirm they contain correlation IDs and
   status/duration but never guest links, bodies, contact emails or secrets.
7. Verify the app remains healthy after a graceful SIGTERM/redeploy, and check
   that queue items are not silently duplicated.

## Operational monitoring and incident response

Monitor externally (provider-specific setup is NOT included): availability of
both probes, HTTP 5xx rates, 95th percentile response time, managed Postgres
CPU/connections/storage, backup and restore success, email QUEUED age, FAILED
count, and REVIEW count. An item in REVIEW may already have reached Resend;
never blindly resend it.

### Safe rollback

1. Stop new deployments and disable the email worker if needed.
2. Preserve a snapshot of the database and capture the current release SHA
   and migration versions.
3. Restore a previous application image **only if** its code supports the
   migrated database schema. Prisma `migrate deploy` does not automatically
   undo migrations.
4. For incompatible migrations, plan a **forward repair** or a reviewed DB
   restore with an explicit data-loss assessment.
5. Re-run smoke checks and inspect delivery records for uncertain outcomes.

Never run `prisma migrate reset` on production.

## Remaining launch blockers

Email verification/reset, multi-instance rate limiting, GDPR/data retention
and DSAR policy, independently audited security review, encrypted backup
restore rehearsal, real sender and verified delivery webhooks, accessibility,
load testing, alerting and live cloud smoke checks are not claimed as complete.

See `docs/ADR-008-production-runtime-and-deployment.md`.
