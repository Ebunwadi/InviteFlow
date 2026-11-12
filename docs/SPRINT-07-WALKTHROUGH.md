# InviteFlow Sprint 7 — Invitation email delivery

## What was added

Invitations can now be queued individually by an authenticated organiser,
processed by a database-backed worker and displayed in an email-delivery
history. Local development defaults to a **simulation**; it does not send
real messages unless configured explicitly.

## Reading order

1. `apps/api/prisma/schema.prisma` and migration
   `20261112000100_email_deliveries`.
2. `apps/api/src/modules/delivery/email-delivery.service.ts`: owner
   permission checks, idempotent queue/retry/cancel and history.
3. `email-worker.service.ts`: periodic claims, processing lease,
   token/recipient revalidation and uncertain outcome behaviour.
4. `email-provider.ts`: safe email body construction; preview versus
   Resend transport with provider idempotency.
5. `email-delivery.controller.ts`: session-guarded endpoints.
6. `apps/web/src/app/dashboard/events/[eventId]/email/page.tsx`: UI.
7. Unit and PostgreSQL integration tests in the delivery module.

## Start locally — no actual emails

```bash
git fetch origin
git checkout feature/sprint-07-email-delivery
npm ci
npm run db:up
npm run db:generate
npm run db:migrate
```

Keep your Sprint 4 invitation signing secret. Add the following to
`apps/api/.env`:

```dotenv
EMAIL_DELIVERY_MODE=preview
EMAIL_WORKER_ENABLED=true
PUBLIC_WEB_URL=http://localhost:3000
```

Run `npm run dev`, open an event, and select **Email delivery**. You should
see the clear banner **Preview mode — nothing is emailed**.

1. Publish the event and invitation design.
2. Add a guest party with a valid contact email.
3. Issue the party's private invitation link.
4. Open Email delivery and click **Send email**; confirm the recipient.
5. Refresh: the job moves QUEUED → PROCESSING → PREVIEWED. No real email
   was sent; it is a dry-run verifying the queue.
6. Queue another request, then revoke the party's private link before the
   worker claims the job. The job should become CANCELLED.
7. Queue another request and change the recipient email: the old queued job
   should become CANCELLED on processing.
8. Attempt to queue an email for an archived event or party with no email:
   expect a clear validation error.

## Real sending (deliberate configuration only)

Use a verified sending domain and server-side API key. Set:

```dotenv
EMAIL_DELIVERY_MODE=resend
EMAIL_WORKER_ENABLED=true
PUBLIC_WEB_URL=https://your-production-inviteflow-domain.example
RESEND_API_KEY=your-secret-from-provider
EMAIL_FROM=InviteFlow <invitations@your-verified-domain.example>
```

The API calls `POST https://api.resend.com/emails` with a stable
`Idempotency-Key`. A response of ACCEPTED means Resend accepted the request,
**not** that the mailbox received it. No webhook processing is implemented
in this sprint; do not display "Delivered" for an accepted email.

## API endpoints

All routes require a valid organiser session cookie.

| Method | URL suffix (under `/api/v1/events/:eventId`) | Purpose |
|---|---|---|
| GET | `/email-deliveries` | Most recent 200 jobs |
| GET | `/email-deliveries/settings` | Current delivery mode and worker status |
| POST | `/email-deliveries/parties/:partyId` | Explicitly queue party email with `{"requestId":"UUID"}` |
| POST | `/email-deliveries/:deliveryId/retry` | Retry a definitely failed job |
| POST | `/email-deliveries/:deliveryId/cancel` | Cancel a still-queued job |

### Acceptance checks

- [ ] Create preview and confirm no actual provider call
- [ ] Repeating the same requestId yields the same job
- [ ] Revocation/archiving/recipient changes cancel unsent jobs
- [ ] Guest/organiser isolation for all delivery actions
- [ ] No raw invitation token in delivery database or API history
- [ ] Real provider errors show FAILED or REVIEW without duplicate sends
- [ ] CI passes migrations, TypeScript, lint, tests and builds
- [ ] Browser UI checked on desktop and mobile
