# Sprint 8 — Production readiness walkthrough

## Purpose

Sprints 1–7 built the invitation/RVSP product. Sprint 8 makes its operation
more predictable through environment validation, deployment artifacts,
health endpoints, privacy-minded logs and automated deployment-build checks.
It does **not** enable any deferred authentication feature or assert public
launch readiness without independent testing.

## Read the changes in this order

1. `apps/api/src/config/runtime-config.ts`: why production env checks fail
   fast, and why local development can still use localhost.
2. `apps/api/src/main.ts`: configuration validation before Nest bootstrap,
   request logging middleware, CORS/origin checks and shutdown hooks.
3. `apps/api/src/observability/request-logging.ts`: how request correlation
   IDs are generated and why we deliberately never log private URLs.
4. `apps/api/src/modules/health/health.controller.ts`: liveness is a
   process signal; readiness tests PostgreSQL.
5. `deploy/Dockerfile`: workspace npm-ci install, generated Prisma client,
   Nest/Next builds, non-root runtime API and web stages.
6. `compose.production.yml`: external DB URL, migration job, API private
   network, web loopback port and container readiness checks.
7. `.github/workflows/ci.yml`: application tests plus a Docker container
   deployment-build job.
8. `docs/SPRINT-08-DEPLOYMENT-RUNBOOK.md`: a controlled deployment and
   recovery sequence with explicit launch blockers.

## Technical concepts

**Liveness vs readiness:** liveness should not depend on a transient DB outage;
otherwise Kubernetes/Docker may repeatedly restart healthy processes. The
readiness check returns 503 while the DB cannot be reached.

**Migrations before app startup:** Prisma schema changes run with
`migrate deploy` in a one-shot job, not in every web/API process. Production
deployments need a database snapshot and a reviewed compatibility plan.

**Request correlation without PII:** logs include request ID, method, status
and duration. They avoid paths and queries because InviteFlow has highly
sensitive bearer invitation URLs. Passwords, cookies and guest emails are
never intentional log fields.

**Next.js reverse proxy:** Browser calls `/api/v1/*` on its own origin.
Next.js forwards those to the private API using an internal destination
configured at build time. HTTPS terminates at a host reverse proxy.

**Container images:** the baseline builder deliberately copies the complete
npm workspace to avoid losing native modules or Prisma client. A smaller
production image can be a later optimisation after runtime smoke testing.

## Review checklist

- [ ] Unit tests for environment validation and health probes pass
- [ ] Existing API and PostgreSQL integration tests remain green
- [ ] Both apps build for production
- [ ] Docker images build and Compose passes syntax/config checks
- [ ] API/web health checks work in real containers
- [ ] No new runtime secrets are included in images
- [ ] Local browser guest and organiser flows remain functional
- [ ] Separate deployment runbook is understood and tested in staging
- [ ] Privacy, auth recovery, email verification, backups and monitoring
      launch blockers are reviewed and assigned owners

Keep the Sprint 8 PR draft until CI and your local checks pass. Don't deploy
publicly solely because CI passes.
