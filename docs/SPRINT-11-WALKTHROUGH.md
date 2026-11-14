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
- Action URLs place credentials in a fragment (`#token=...`). Opening the link **does not send an API confirmation request**: the page only reads the fragment and clears it from the address bar. The verification or consent POST is made solely after a deliberate **button click**. Email link-preview scanners may visit a URL and execute JavaScript without consuming the token or changing consent. Fragments are not included in the initial HTTP GET or typical server access logs.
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
4. Open the **confirmation email** in that inbox. The page should show a **Confirm email preferences** button and remain pending until you click it. After clicking, the success message appears. Confirm that simply opening/reloading the URL does not activate the preference.
5. Open the **welcome email**; verify it contains a working RSVP change link and independent unsubscribe link.
6. Unsubscribe from that email. Reopen the invitation and verify that preferences show notifications off but RSVP remains intact.
7. Check that a guest who declined cannot opt in, an expired/replayed confirmation link cannot activate consent, and unchecking both categories is rejected.
8. Allow five minutes between renewed confirmation requests. In PREVIEW mode no real email will arrive.

**Launch gates:** provider webhooks, delivery/bounce suppression, consent retention/deletion rules, distributed abuse protection and public staging accessibility/security review.

## All outgoing email types are now editable

InviteFlow's organisers can edit the content and visual design of **every
currently supported outgoing email** without changing backend code.

**Event → Email templates** now includes five built-in, workflow-linked
types: Invitation, Reminder, Event Update, Guest Email Confirmation, and
Guest Welcome. Independent CUSTOM cards from Sprint 10 remain available.
Guest confirmation and welcome are **sent now**; Reminder and Event Update
are preview-only until scheduling is implemented.

**Dashboard → Account Email Templates** provides account-scoped templates
for **Verify Email** and **Reset Password** (the latter two cannot be
controlled by an event guest). The editor supports subject, preheader,
heading, message, button, footer, layouts and colours, plus a safe preview
and restore-to-default action.

- Custom text is structured plain text; no arbitrary HTML, scripts or CSS.
- The private action URL always comes from the backend and remains the CTA.
- Guest emails always append a non-removable unsubscribe link. Guest
  confirmations also retain a 48-hour expiry and opt-in disclosure.
- Account emails always append non-removable security notices and
  one-hour (reset) / 24-hour (verification) expiry.
- **Queued jobs snapshot the version of the chosen template**. Editing a
  template later does not change emails already awaiting delivery.
- Existing old queued jobs with no snapshot use their original legacy
  format; no migration deletes or rewrites them.
- A new database migration `20261114000600_all_email_templates`
  adds account-owned templates, guest-email template types and the nullable
  durable-job snapshots. Existing event templates are preserved.
- Account settings are private to each organiser. New organisers receive
  built-in account email copy until they save their own.

### Scanner-resistant verification and confirmation

The confirmation link now opens a simple review screen. Only the user pressing
the **Verify my email** button on `/verify-email#token=...`, or **Confirm
email preferences** on `/notifications/confirm#token=...`, triggers the
secure one-time POST. Merely opening the URL, including through an email
preview or a JavaScript-capable link scanner, **does not verify anything**.
The same safeguard applies to unsubscribing: the user must press
**Unsubscribe** on its own page.

The two-click sequence (email link, then confirmation button) is intentional.
It prevents ordinary and JavaScript-capable email-link *preview* systems from
consuming action tokens. No server GET performs a mutation and URL fragments
are removed from the address bar after being captured by the browser.
A highly interactive scanner that simulates button clicks is a residual
risk, so never claim that this eliminates every imaginable automated action.

**Manual QA**: create fresh verification/guest-confirmation emails, follow
their links in one browser, and verify the relevant account/consent state
remains unchanged until the confirmation button is pressed. Then verify
that the button completes the intended action and that replaying its link
does not repeat it. Also test unsubscribe: viewing its link alone must
not revoke any preferences.
