# InviteFlow — Free Render testing deployment

This Blueprint is for **temporary functional testing only**. It does not
deploy InviteFlow automatically and must not be used for a live event,
critical guest check-in, or scheduled email delivery.

## Free architecture

- `inviteflow-web-ebunwadi` — public, free Next.js web service
- `inviteflow-api-ebunwadi` — public, free NestJS web service
- `inviteflow-db-ebunwadi` — free PostgreSQL 16, 1 GB fixed storage

All resources are in the Frankfurt region. **Free web services cannot
receive private-network traffic**, so the API is a second public web
service. The Next.js server proxies `/api/v1/*` to the API's external
HTTPS address. The browser still uses the frontend's own domain for
login, invitations, and guest check-in.

The Blueprint uses Render's `fromService.envVarKey:
RENDER_EXTERNAL_URL` to resolve the frontend and API origins without
guessing their generated `onrender.com` subdomains. The API rejects
unsafe requests whose Origin is not the frontend's expected origin.

## Testing restrictions you must know

- After **15 minutes idle**, each free web service sleeps. A cold
  request can take roughly a minute to wake a service. Two sleeping
  services may make initial API requests especially slow.
- Free web services share **750 instance-hours per month across the
  workspace**, including other projects you already run. Exhausting
  the workspace allowance suspends free services for the month.
- Free PostgreSQL has a strict **30-day lifetime** and **1 GB size**.
  It has **no backups**. After expiry, only upgrading it during the
  14-day grace period can recover the data; after that it is deleted.
- A free web instance has an **ephemeral filesystem**, so files written
  during runtime cannot be treated as durable storage.
- Free instances cannot run one-off jobs or pre-deploy commands.
  The API therefore runs **`prisma migrate deploy` on startup**, before
  `npm run start`, using the TLS wrapper.
- Email workers and SMS/WhatsApp are **disabled** in this test stack.
  While the API sleeps, timers and scheduled tasks do not run. Do not
  use free hosting for 48-hour guest-pass notifications or a real gate.
- Render's free service build minutes and outbound bandwidth have
  separate workspace usage limits. Use test accounts and test data,
  not real guest information.

## How to test the free Blueprint

1. Review `render.yaml` on the deployment branch.
2. In Render, make sure GitHub deployment credentials have access to
   the private `Ebunwadi/InviteFlow` repository.
3. After merging a green PR, open the Render Blueprint and choose
   **Plan**. Check that *all three plans say `free`*.
4. Explicitly approve the reviewed, free plan to create the resources.
   Committing or planning never provisions them.
5. The NestJS API may start after database migration. Render links
   both services to the public web and API URLs automatically.
6. Open the frontend's HTTPS address and check:
   `/api/v1/health/live` and `/api/v1/health/ready` through the
   **web** address. The API has a separate public URL on this tier.
7. Test registration/login, event creation, visual invitation design,
   private guest RSVP, roles, draft publishing and check-in.
8. Before testing an API workflow, access the backend's public
   health endpoint directly if it has slept. API cold starts can take
   longer than the frontend's own first request.
9. Capture failures without sharing secrets, invitation tokens,
   contact details, or real guest data.

The app uses Render-generated independent signing secrets and the
private database URL. `scripts/with-render-db-tls.mjs` adds
`sslmode=require` before Prisma migrations and runtime.

## Going from free testing to a real launch

Use an always-on web/API deployment and a database with backups and a
restore procedure. Move the API behind Render's private network as a
paid private service, update the frontend to use the private host,
and run migration and provider tests.

Do not upgrade the testing plan blindly without checking service-type
restrictions: a service's type can be difficult or impossible to change
in place. Create replacement resources if necessary.

Before accepting real events, finish:
`docs/COMPLETE-E2E-MANUAL-TEST-PLAN.md` and
`docs/RELEASE-ACCEPTANCE-CHECKLIST.md`.
