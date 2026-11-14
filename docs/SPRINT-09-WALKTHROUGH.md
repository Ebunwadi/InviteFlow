# InviteFlow Sprint 9 — Email verification and password recovery

## Status
Feature branch only; public launch is **not** certified. Sprint 7 already supports
Resend/preview delivery of invitation emails. Sprint 9 adds a separate durable
queue for account messages, reusing the same provider configuration.

## Read the code in order
1. `prisma/schema.prisma`, migration `20261114000100_account_recovery`:
   account action tokens and transactional email jobs, distinct from guest invitations.
2. `account-email/account-token.ts`: purpose-bound HMAC link, one-time token
   hashing and constant-time signature comparison; no raw link in the database.
3. `account-email/account-email.service.ts`: atomic token/email-intent creation
   and five-minute account-specific resend suppression.
4. `account-email/account-email.worker.ts`: reliable mail processing,
   validation of link validity/email, provider idempotency, ambiguous-send REVIEW.
5. `auth/auth.service.ts`: verify email, request a reset without account
   enumeration, single-use reset, revocation of **all** existing login sessions.
6. `auth/auth.controller.ts`: public endpoints with throttling, one
   authenticated resend route.
7. `apps/web/src/app/(auth)/...`: recovery/verification screens and the
   dashboard's email verification prompt.

## Local configuration
Keep Sprint 8 settings. Add a **different**, random account secret to
`apps/api/.env` (never commit real secrets):

```dotenv
ACCOUNT_ACTION_SECRET=<a separate 32+ byte secret>
EMAIL_DELIVERY_MODE=preview
EMAIL_WORKER_ENABLED=true
PUBLIC_WEB_URL=http://localhost:3000
```

Generate a secret locally with
`node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`.
Apply the Prisma migration, then run API and web. In preview mode,
**no verification/reset email reaches any inbox**. This is intentional:
the worker records PREVIEWED but never sends. For an end-to-end mailbox
test, use a deliberately configured and verified Resend sender and
a public HTTPS origin; do not enable it accidentally.

## Endpoints
All are under `/api/v1/auth`:

| Method | Path | Request | Outcome |
|---|---|---|---|
| POST | `/register` | existing DTO | Creates user, session and verification-email intent atomically |
| POST | `/forgot-password` | `{"email":"..."}` | Generic response for both known/unknown users |
| POST | `/reset-password` | `{"token":"...","newPassword":"..."}` | Single use; expires after one hour; revokes all sessions |
| POST | `/verify-email` | `{"token":"..."}` | Single use; expires after 24 hours |
| POST | `/verification/resend` | authenticated cookie | Generic response; five-minute cooldown |
| GET | `/me` | authenticated cookie | Adds `user.emailVerified` boolean |

The browser receives a link such as
`https://example.com/reset-password#token=...`. Fragment is removed from
address bar after reading; credential is sent only as JSON in POST body.

## Automated verification
- [x] New unit tests for token tampering, purpose binding and HTML escaping
- [x] PostgreSQL integration tests authored for verification, reset, sessions and retries
- [ ] GitHub Actions TypeScript, lint, Jest, integration and production builds green
- [ ] Local browser QA (registration, reset and verification)
- [ ] Verified real sender and mailbox receipt (explicit real-provider test)
- [ ] Provider-signed webhooks and bounce/delivery reconciliation
- [ ] Account-recovery support escalation, cross-replica rate limiting and threat review

### Important limitations
- Existing users are not silently marked as verified. They can sign in and
  explicitly request a verification link.
- Sprint 9 does not yet block all organiser actions for unverified accounts.
  Gating such actions requires a separate product decision and migration plan.
- Preview mode cannot deliver a usable link to an actual email inbox.
- ACCOUNT_ACTION_SECRET rotation invalidates all outstanding account links.
- Provider ACCEPTED is **not** mailbox-delivered confirmation.
- An ambiguous account-email send is marked REVIEW and not automatically retried.
- Shared rate limiting, domain reputation, webhooks, backups and staging
  browser checks remain release blockers.

## Suggested manual QA
Register a new organiser, confirm the banner appears, deliberately configure
real sending on a non-public staging instance, follow the verify link, and
refresh the dashboard. Request a reset for a known and unknown email (both
must show the same message). Change password, verify old sessions fail,
new password works, and replay of the link is rejected.

## Send real emails from Gmail — one-laptop localhost test

For this test, you can use a personal Gmail address as the **sender**. The
recipient may be any other email inbox accessible in a browser on the **same
laptop**. No HTTPS tunnel or public deployment is needed: the email contains
links back to `http://localhost:3000`, where InviteFlow runs locally.

This exception is deliberately restricted to `EMAIL_DELIVERY_MODE=gmail`
with `NODE_ENV=development` and a localhost/127.0.0.1 HTTP origin.
Resend still requires a public HTTPS address, and Gmail sending is disabled
in production. Do not forward these localhost links to other people or try
them from a different computer/phone; `localhost` resolves to **their** device.

1. In the Google account used as sender, enable 2-Step Verification, then
   create a **Google App Password** (16 characters) if your account offers it.
   Never use the regular Gmail password.
2. On the Sprint 9 feature branch, install dependencies, start PostgreSQL,
   generate Prisma, and apply migrations:

```bash
npm ci
npm run db:up
npm run db:generate
npm run db:migrate
```

3. Keep your existing independent, randomly generated
   `INVITATION_LINK_SECRET` and `ACCOUNT_ACTION_SECRET`. Add the following
   **locally** to `apps/api/.env`:

```dotenv
NODE_ENV=development
FRONTEND_URL=http://localhost:3000
PUBLIC_WEB_URL=http://localhost:3000
EMAIL_DELIVERY_MODE=gmail
EMAIL_WORKER_ENABLED=true
GMAIL_SMTP_USER=youraddress@gmail.com
GMAIL_SMTP_APP_PASSWORD=YOUR_16_CHARACTER_APP_PASSWORD
```

4. Run `npm run dev`. Open `http://localhost:3000` in your laptop's browser.
   Register a *different email inbox* you control as a test organiser (or use
   an existing account and click `Resend verification`). Open the recipient
   inbox on this same laptop; click `Verify email` and confirm the result.
5. Use `Forgot password` for the same test organiser. Open the reset email
   on this laptop, choose a new password, then confirm the old session and old
   password no longer work. Verify the link cannot be used twice.
6. For guest invitation tests, publish a test event and design, create a test
   guest with a different inbox, issue the private link and use the event's
   `Email invitations` page to send it. Check delivery status and RSVP.
7. After testing, set `EMAIL_DELIVERY_MODE=preview`, restart the API and
   revoke the dedicated app password if it is no longer needed.

**Security notes:** Personal Gmail SMTP is a temporary development transport,
not the production sending strategy. Do not commit or paste app passwords,
real guest personal data or account recovery links into GitHub, logs or chat.
SMTP ACCEPTED means Gmail accepted the message, not that it reached the inbox.
An uncertain send remains REVIEW and is not automatically retried. For tests
outside the laptop, use a genuine HTTPS staging deployment or tunnel.


## Guest contact edit regression (Sprint 9 QA)

When an organiser adds a recipient address to an already-responded party,
the UI now PATCHes **only changed fields**. The server independently checks
whether names/seats/eligible sessions *actually* changed (rather than trusting
their presence in a PATCH request). Updating contact email, phone or label
preserves the RSVP, stable guest IDs and the invitation's current valid link.
Structural guest/seat/session changes after RSVP remain prohibited on this
endpoint; use the separately audited RSVP correction flow for attendance.
The Edit form explains this restriction. Real PostgreSQL regression tests cover
contact-only edits, older full-form payloads, unchanged member IDs, invitation
validity, ownership and RSVP protection.
