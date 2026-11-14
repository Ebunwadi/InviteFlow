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
