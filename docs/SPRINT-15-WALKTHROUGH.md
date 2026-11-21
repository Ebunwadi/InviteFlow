# Sprint 15 — Scheduled reminders and event update emails

**Status:** Draft, stacked on Sprint 14 (PR #14). Do not merge to main
until the Sprint 14 dependency has merged and Sprint 15 CI/browser QA passes.

## What has been added

From **Event → Guest notifications**, an organiser or co-organiser can:
- Choose one published event session, and **Reminder** or **Event Update**.
- Choose **send on next worker tick** or a future date/time displayed in the
  event's IANA timezone (DST gaps/ambiguous local times are rejected).
- Give the campaign an internal name, create it, see its queue/acceptance
  status without refreshing, and cancel it.
- Edit the relevant design from **Email templates** *before* scheduling.
  Creating a campaign snapshots the active editable template; later edits
  do not silently change emails that have already been scheduled.

The worker runs every five seconds when EMAIL_WORKER_ENABLED=true, creates
one unique job per qualifying guest party, and attempts up to ten deliveries
per tick. It catches up after a restart while the relevant session has not
begun. PREVIEW mode reports PREVIEWED but never actually sends an email.
Gmail SMTP is development-only; Resend is the configured production provider.

## Audience and delivery rules

- Only published events with a session that has **not started** can send.
- The guest must have an **ATTENDING RSVP** and at least one participant
  accepted into the selected session. The current private invitation must
  still be valid and non-revoked.
- **REMINDER** uses guests with a verified, ACTIVE reminders opt-in.
  **EVENT_UPDATE** uses a separately verified, ACTIVE updates opt-in.
- The organiser's imported/typed contactEmail is never proof of ownership.
- The address, preference version, session, RSVP and invitation are checked
  again immediately before sending; withdrawing consent cancels queued mail.
- The campaign email includes the event/session details and private
  invitation link. A trusted unsubscribe link is appended, regardless of
  how an organiser changes the template.
- No raw bearer links or unsubscribe tokens are stored in the job row.
- Delivery jobs have a database unique key (campaignId,partyId);
  racing workers cannot enqueue the same party for a campaign twice.
- Ambiguous SMTP/API outcomes or expired leases enter REVIEW, never
  auto-resend. ACCEPTED means provider accepted the message, **not inbox
  delivery proof**. Rate-limited jobs can retry with the stable provider
  idempotency key.
- Maximum ten newly created campaigns per event per 24 hours, eight
  non-cancelled campaigns per session and four create requests per minute
  per authenticated client.

## Local verification

1. Check out feature/sprint-15-guest-campaigns and configure your existing
   apps/api/.env. Run npm ci, npm run db:generate, npm run db:migrate, npm run dev.
2. Create a published test event with a session 2–3 hours away.
3. Accept one guest RSVP. Subscribe to Reminders, **verify** that email address,
   then edit the **Reminder** email design in Event → Email templates.
4. Open Event → Guest notifications, create a **Reminder** campaign, Send now.
   Within a worker tick, its history should show PREVIEWED (preview mode)
   or ACCEPTED (real configured provider). No manual refresh is needed.
5. Confirm subject/body match your frozen design, the invitation link
   opens, and the unsubscribe link works. Check the guest inbox in Gmail mode.
6. Create an Event Update campaign when **updates opt-in is disabled**.
   It must not send to the reminders-only guest.
7. Create a scheduled reminder for tomorrow, cancel it, and confirm it
   does not send even after the worker reaches that time.
8. Test declined RSVP, revoked invitation, changed session start,
   unsubscribed preference and an unauthorised supervisor. All must
   prevent further sending.
9. Run npm run typecheck, npm run lint, npm test,
   npm run test:integration -w @inviteflow/api and npm run build.

## Current limitations

- Campaigns are **email only**. WhatsApp and SMS require separate,
  verified phone-consent flows and compliant providers.
- A campaign targets only **one session**. This prevents guests RSVP'd for
  just the ceremony receiving updates about a reception they did not accept.
- These are organiser-created campaigns, **not automatic recurring reminders**.
- The currently edited Reminder/Event Update template supplies the whole
  message content; edit it before scheduling an announcement. There is
  no per-campaign inline editor yet.
- Once an email is provider-accepted, cancellation cannot recall it.
- Production release needs real inbox/browser tests, verified sending domain,
  bounce and complaint webhooks, suppression policy, data retention policy,
  queue/load testing and operational monitoring.

### Code map

- Prisma: apps/api/prisma/schema.prisma and
  migrations/20261121000400_guest_campaigns/migration.sql.
- API controller and authorisation: src/modules/campaigns/guest-campaigns.controller.ts
  plus TeamAccessService MANAGE check.
- Campaign creation/summary: src/modules/campaigns/guest-campaigns.service.ts.
- Worker: src/modules/campaigns/guest-campaigns.worker.ts.
- Tests: src/modules/campaigns/guest-campaigns.integration.spec.ts.
- Web UI: apps/web/src/app/dashboard/events/[eventId]/notifications/page.tsx.
