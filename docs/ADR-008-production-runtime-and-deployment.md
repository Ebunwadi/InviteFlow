# ADR-008 — InviteFlow runtime, deployment and security gates

**Status:** Sprint 8 baseline. **This does not certify production launch.**

## Decision

The production-oriented reference deployment consists of:
- One build context for the existing npm workspace (NestJS + Next.js).
- Two runtime targets: `api` and `web`. Build step generates Prisma 7
  client and builds both apps.
- A separate, one-shot `migrate` service that runs
  `prisma migrate deploy` **before** serving the new code.
- A managed/external PostgreSQL database, never the local development Compose
  credentials or an internet-exposed Postgres port.
- The API on a private Compose network; Next.js forwards same-origin
  `/api/v1/*` requests using `API_INTERNAL_URL=http://api:8001`.
- The web container bound to host loopback port 3000. Put an HTTPS-terminating
  reverse proxy in front of it. Do not publicly expose port 8001.
- Environment variables delivered at runtime, not baked into container images.
  The Next.js internal rewrite destination **is compiled at build time** and
  requires a rebuild if the internal service address changes.

### Operational trade-off

The initial Dockerfile copies the complete compiled workspace and
`node_modules` to the runtime stages. It is deliberately larger than a
fully pruned standalone bundle but avoids accidentally omitting Prisma 7
runtime files, Next.js assets or native password hashing dependencies.
Optimisation follows a successful container smoke test. Run as a non-root
`node` user; never copy `.env` files into images.

## Configuration

`validateRuntimeConfig()` fails before startup if production is missing
`DATABASE_URL`, a sufficiently long `INVITATION_LINK_SECRET`, explicit HTTPS
`FRONTEND_URL` and `PUBLIC_WEB_URL`, valid session timeouts, or supported
email mode flags. The production database URI must identify a non-loopback
PostgreSQL host and explicitly request TLS via sslmode=require, verify-ca or
verify-full (prefer verify-full when the provider supports certificate
validation). Real email mode additionally requires the Resend key and
verified `EMAIL_FROM`. The app never emits their values to error logs.

The application uses a host-prefixed, Secure, HttpOnly, SameSite=Lax session
cookie in production. Private invitation URLs must use HTTPS. The app enforces
an origin check for unsafe HTTP methods; reverse proxy and load balancer
configuration must preserve the expected Origin and Host.

**Limitation:** Existing auth throttling uses per-process memory storage.
Multiple replicas require a shared limiter and edge rate limiting to prevent
password attacks. This is not addressed by a PostgreSQL queue.

## Health and privacy-conscious telemetry

- `GET /api/v1/health/live` tests only whether the process can handle HTTP.
- `GET /api/v1/health/ready` verifies PostgreSQL and returns HTTP 503 with a
  generic message if the database is unavailable.
- `GET /api/v1/health` remains as a readiness-compatible alias for existing
  integrations.
- A middleware sends/returns `X-Request-Id`, logs JSON with only method,
  numeric status and elapsed time. It intentionally **does not log paths,
  queries, bodies, referrers, IPs, private guest tokens or emails**.
- Nest shutdown hooks close the Prisma pool and stop the email worker timer
  during container shutdown.

This is a *baseline* and not a full monitoring/incident response stack.
Production monitoring requires external aggregation/alerts for errors,
database readiness, email queue age, workers in REVIEW, saturation and
backup failures. Alerting providers are not configured by this PR.

## Before any real public launch

The following decisions and controls are still required:
1. Email verification and password reset/recovery. These were intentionally
   postponed during earlier sprints and are not silently enabled here.
2. Recovery plan for privileged/administrator access, incident response
   ownership and secret rotation tests (including guest-link invalidation).
3. External shared rate limiting and reverse-proxy/WAF policies if multiple
   API instances or public traffic are expected.
4. Confirmed TLS configuration for managed PostgreSQL, domain/DNS and proxy.
5. Privacy notice, retention/deletion rules for guests, exports, RSVP history,
   correction audit and email delivery records; consent and lawful basis.
6. Tested encrypted database backups, staging restore and migration rollback
   procedure; tested deploy/rollback on actual hosting.
7. Verified sender/domain and real email sending; secure, signed webhook
   processing for bounces/delivered events is still deferred.
8. Penetration/security review, performance/load tests and real mobile/browser
   accessibility review; CI is not a substitute for these checks.

## Related

- `deploy/Dockerfile`
- `compose.production.yml`
- `docs/SPRINT-08-DEPLOYMENT-RUNBOOK.md`

## Browser-facing security headers

The Next.js frontend now sets noindex/no-store/no-referrer for private
invitations and no-store/noindex for organiser dashboards. General pages use
X-Frame-Options DENY, nosniff and restrictive browser feature permissions.
TLS/HSTS and redaction of the reverse-proxy **request URI** must be enforced
at the edge: a default access log containing `/invite/{token}` would leak
the bearer credential, even if application logs do not.

A strict nonce-based Content-Security-Policy is deferred until all frontend
inline styles and dependencies have been audited. Do not add an untested CSP
just to tick a compliance box.

For production builds, `API_INTERNAL_URL` is required explicitly: a missing
setting must not silently embed a localhost backend into the Next.js artifact.
