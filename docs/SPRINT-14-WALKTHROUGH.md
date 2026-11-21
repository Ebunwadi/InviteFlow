# Sprint 14 — Automatic QR entry pass email

**Status:** Draft PR #14. Sprint 13 is merged into main.

## What is implemented

InviteFlow schedules one check-in email per guest party, **per event
session**, after an accepted session enters its final 48 hours.

The email contains:
- A **real QR PNG image** embedded using an inline Content-ID attachment.
- A **backup special code**, as in Sprint 13.
- The names of accepted guests for that one session.
- A trusted link to the recipient's original private guest invitation.
- Safety guidance. Organiser-edited messages cannot remove the QR or code.

The email's subject, headline, content, visual theme and button are all
editable under **Event → Email templates → Guest QR entry pass**.
The chosen template is frozen at queueing time, so later edits won't
alter pending messages. The QR, code and invitation token are never
stored in the email-job table. They are reconstructed only at send time.

A job is scheduled only if the event is PUBLISHED, the RSVP is ATTENDING,
the invitation is valid, at least one attendee has accepted that session,
and the party has **verified its email address and opted into reminders**.
Unverified organiser-supplied contact emails are not used for this
automatic distribution. The same guest can unsubscribe before dispatch,
which causes the queued email to be cancelled.

**Schedule:** A worker tick runs every 30 seconds when
`EMAIL_WORKER_ENABLED=true`. Each tick drains up to 10 queued emails, rather\nthan sending one every 30 seconds; it catches up after a restart if the
session has not started. No new mail is sent after session start.
The database unique constraint (partyId,sessionId) prevents double
scheduling even when many workers run. Resend and Gmail use the same
existing email provider; PREVIEW mode never sends real mail.

**Delivery accuracy:** ACCEPTED means accepted by the provider, not
verified inbox delivery. Ambiguous SMTP/API outcomes or crashed-worker
leases are REVIEW, not automatically resent, to avoid duplicate mail.

## Test locally with Gmail

1. Checkout `feature/sprint-14-scheduled-checkin-delivery`.
2. Run `npm ci`, `npm run db:generate`, `npm run db:migrate`,
   and `npm run dev`.
3. Keep your existing Gmail test settings in the API environment:
   `EMAIL_DELIVERY_MODE=gmail`, `EMAIL_WORKER_ENABLED=true`,
   `NODE_ENV=development`, `PUBLIC_WEB_URL=http://localhost:3000`
   and the configured Gmail App Password.
4. Create a disposable published event and a session beginning
   **2–3 hours from now**. Invite a guest party and accept the
   invitation for the session.
5. **Before verifying the guest's reminder email**, edit and save
   **Guest QR entry pass** in the organiser's event email studio.
   The worker freezes the active version as soon as the verified
   reminder subscription becomes eligible.
6. From that guest's invitation, opt into **Reminders** using your
   accessible inbox. Confirm ownership using the verification email.
   Without that confirmation, NO private QR email is sent.
7. Within a worker tick, the gate **Scheduled QR pass emails**
   section should show the email job. Refresh the status; it
   should become ACCEPTED when Gmail accepts it.
8. Open your inbox. Confirm the image, backup code, recipient's
   names, and link back to the invitation. Test the code at the
   gate with Sprint 13's scanner.
9. Restart the server and confirm a second email is not queued.
   Changing the design after queueing should not alter the queued
   message.
10. Test a second session more than 48 hours away, an unverified
    email preference, unsubscribing before dispatch, or a declined
    RSVP. The corresponding email must not be sent.

## WhatsApp and SMS

**Not automatically delivered in this PR.** The guest's phone number
must be verified and their consent recorded before transmitting private
QR/barcode credentials. A messaging provider and, for WhatsApp proactive
business messages, an approved template will also be required.
An unverified phone number typed by an organiser is not sufficient.

Until this is implemented, guests can still open their invitation
link to view the released QR pass and backup code. Do not describe this
as email + WhatsApp + SMS automated delivery: only email is active.

## Security and rollout

- The API's QR email status endpoint is available only to an
  organiser/co-organiser; supervisors cannot see recipients.
- The QR/png rendering uses only local Node code, not a third-party
  QR generator or tracking image host.
- Invalid invitation, wrong session, changed consent, started event
  or declined RSVP cancels a pending email.
- No automatic retries for ambiguous provider outcomes.
- Production launch needs staging mailbox QA, verified sender-domain
  setup, delivery/bounce webhooks, suppression policy, privacy
  retention review and a load test of concurrent scheduled sends.

New migration: `20261121000300_scheduled_checkin_delivery`.
