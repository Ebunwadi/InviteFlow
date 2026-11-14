# Sprint 11 — Guest Notification Preferences

**Status:** Feature branch / draft PR. Sprint 10 is merged.

## Guest journey

1. Open a private invitation, RSVP **Attending** (or change an existing RSVP).
2. In **Wedding reminders & updates**, enter your email and choose event reminders, updates, or both. This is optional and separate from your RSVP.
3. Click **Request email confirmation**. InviteFlow creates a PENDING preference and queues an email. It does not activate notifications yet.
4. Open the email and click the **Confirm my preferences** link. The new page requires a deliberate **Confirm** click. A verified preference becomes ACTIVE.
5. InviteFlow queues a welcome/thank-you email containing a private **View or change my RSVP** link and a **Stop or cancel event emails** link.
6. The recipient may unsubscribe without an organiser account, even if the original invitation was revoked. They must explicitly click to unsubscribe (no automatic GET action).
7. From their invitation page, guests can also switch off optional emails while keeping their RSVP.

**Out of scope:** Sprint 11 only sends confirmation and welcome messages. Automated reminders, event-update campaigns, SMS/WhatsApp and QR codes will be implemented later.

## Security model

- Guest consent is recorded per invited party, not inferred from the organiser's contactEmail.
- A valid published invitation and an ATTENDING RSVP may *request* opt-in but cannot make an unverified mailbox ACTIVE.
- Confirmation expires after 48 hours. Recipient address/consent changes invalidate old action credentials.
- Confirmation and unsubscribe tokens are domain- and purpose-bound HMACs based on the already configured ACCOUNT_ACTION_SECRET, independent of the invitation signing key.
- Database records store a random 32-byte nonce and **only hashes of signed tokens**, not the raw link.
- Action URLs place credentials in a fragment (`#token=...`). The client reads it and sends a JSON POST body only on a user click. No bearer token in a server GET route/query.
- Explicit email category choices, five-minute resend cooldown, five confirmation requests per party per rolling 24 hours, plus API throttling.
- A durable PostgreSQL email job is pinned to a preference version and address; stale or unsubscribed jobs are cancelled at send time.
- SMTP/provider ACCEPTED is not inbox DELIVERED. Uncertain sends remain REVIEW, never blindly retried.
- Public status API does not reveal recipient email addresses.

## Domain design

- GuestNotificationPreference — status PENDING / ACTIVE / UNSUBSCRIBED, remindersEnabled, updatesEnabled, verifiedAt, unsubscribedAt, version and action-token hashes.
- GuestNotificationEmailJob — durable CONFIRM and WELCOME queue, status/attempts/leases and provider metadata.
- Database migration: `20261114000500_guest_notification_preferences`. It adds tables without modifying any existing event, guest or RSVP rows.
- Action endpoints are all `POST /api/v1/public/guest-notifications/*`: `status`, `subscribe`, `confirm`, `unsubscribe`, `unsubscribe-invitation`.
- Guest-facing pages: `/notifications/confirm` and `/notifications/unsubscribe`.
- Source: `apps/api/src/modules/guest-notifications/`; frontend components: `guest-notification-preferences.tsx` and `guest-notification-action.tsx`.

## Local Gmail test

1. Pull `feature/sprint-11-guest-notification-optin`. Run `npm ci`, `npm run db:generate`, `npm run db:migrate`, and `npm run dev`.
2. Keep your working Gmail SMTP settings in `apps/api/.env` with `EMAIL_WORKER_ENABLED=true` and the already configured ACCOUNT_ACTION_SECRET and INVITATION_LINK_SECRET. Do not share secrets.
3. From the same laptop, accept a published invitation and opt into one or both categories using an email inbox you control.
4. Open the **confirmation email** in that inbox; click the confirmation link, then the confirmation button.
5. Open the **welcome email**; verify it contains a working RSVP change link and independent unsubscribe link.
6. Unsubscribe from that email. Reopen the invitation and verify that preferences show notifications off but RSVP remains intact.
7. Check that a guest who declined cannot opt in, an expired/replayed confirmation link cannot activate consent, and unchecking both categories is rejected.
8. Allow five minutes between renewed confirmation requests. In PREVIEW mode no real email will arrive.

**Launch gates:** provider webhooks, delivery/bounce suppression, consent retention/deletion rules, distributed abuse protection and public staging accessibility/security review.
