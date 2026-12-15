# Deploying InviteFlow on Render

This is a **reviewable paid infrastructure plan**, not a live deployment.
The root render.yaml provisions a public Next.js service, a private NestJS
service, and PostgreSQL 16, all in Frankfurt. It keeps auto-deploys off.

## Before approving the Blueprint

1. Confirm Render has access to the private GitHub InviteFlow repository.
2. Read Render's preview of the actual monthly cost. Paid services and
   storage charges begin when the Blueprint's first sync is approved.
3. Confirm the intended region, database size, and resource names.
4. Verify the frontend's exact HTTPS domain after creation. The API's
   FRONTEND_URL and PUBLIC_WEB_URL values in render.yaml must match the
   actual live frontend origin. Update and redeploy if Render gives a
   different address.
5. Complete full acceptance testing before opening the application to
   real guests. Phone messaging and real email start disabled.

## Environment and networking

- Render generates separate signing secrets, which must remain stable
  once invitations are sent.
- The private API receives DATABASE_URL from the managed database.
  The scripts/with-render-db-tls.mjs wrapper enforces sslmode=require
  for migrations and runtime. The private database uses a self-signed
  certificate; sslmode=require encrypts transport without hostname
  verification.
- Next.js receives RENDER_API_INTERNAL_HOST from the API's private
  service reference at build time and proxies all /api/v1 requests.
- The database external IP allowlist is empty, so use Render's internal
  connection, not an external URL.

## Validation and staged rollout

Run locally without provisioning any service:

    node --test scripts/with-render-db-tls.test.mjs
    render blueprints validate render.yaml

After the Blueprint plan is reviewed and approved, check the public
frontend /api/v1/health/ready endpoint, sign up with test mailboxes,
create and publish a test event, RSVP, check team permissions, print
and scan passes, and test offline reconciliation.

Configure Resend only after the verified sender domain, HTTPS callback
and signed delivery webhooks have been tested. Enable the API email
worker on **one** instance. Do not enable Twilio or automatic retries
until those flows have passed provider and consent tests.

Before a real event, verify database backup availability and test
restoring a backup to a separate environment. Take snapshots before
Prisma migrations and retain a rollback-compatible release.
Review docs/COMPLETE-E2E-MANUAL-TEST-PLAN.md and
docs/RELEASE-ACCEPTANCE-CHECKLIST.md.

## Releases

The Blueprint sets autoDeployTrigger: off for both services. A
successful merge to main does not automatically deploy new code.
Trigger a controlled deployment only after checks and stage testing.
