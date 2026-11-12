# ADR-007 — Explicit, safe invitation email delivery

**Status:** Sprint 7 baseline.

## Why a database-backed queue?

InviteFlow already uses NestJS, PostgreSQL, and Prisma. Email delivery is a
slow external side-effect that must not happen directly in the organiser's
HTTP request. The smallest reliable first step is an `EmailDelivery` record
in PostgreSQL and a background worker that claims due messages.

This avoids adding Redis/RabbitMQ to the deployment in this sprint. A
dedicated message broker is an option if throughput warrants it later.

## Sending is opt-in and disabled by default

The organiser must explicitly select **Send email** for a named party. The
party must have a valid contact email, an active invitation link pinned to a
published design, and an event in PUBLISHED status.

Default mode is `EMAIL_DELIVERY_MODE=preview`. In preview mode the worker
marks jobs PREVIEWED **without an external network request**; this is not a
real email. Real sending refuses localhost or non-HTTPS invitation origins. For production sending, use `EMAIL_DELIVERY_MODE=resend` with
`RESEND_API_KEY`, a verified `EMAIL_FROM` address and HTTPS
`PUBLIC_WEB_URL`. Turn on `EMAIL_WORKER_ENABLED=true` for one or more
explicitly configured instances. Secrets are environment variables only,
never stored in Git or returned from API requests.

The frontend displays the selected mode and warns when the worker is off.
WhatsApp remains a manual link-sharing workflow and is never auto-sent.

## State machine

```text
QUEUED -> PROCESSING -> PREVIEWED  (local simulation)
                    -> ACCEPTED   (provider accepted; NOT inbox delivered)
                    -> FAILED     (definite non-acceptance)
                    -> REVIEW     (uncertain acceptance; NO automatic retry)
         -> CANCELLED (revoked link, changed email, archived event)
QUEUED -> CANCELLED (organiser cancel)
FAILED -> QUEUED    (explicit retry)
```

- A DB `updateMany` conditional on QUEUED wins the claim; competing workers
  cannot process the same job simultaneously.
- The claim increments attempt count and sets a bounded lease. An abandoned
  PROCESSING lease becomes REVIEW, not QUEUED, because an email could already
  have been accepted by the provider.
- The worker checks the current invitation token hash, revocation, recipient
  email and event status immediately before dispatch. A queued job referencing
  outdated details is cancelled.
- The email carries a private invitation link reconstructed in worker memory
  from the active invitation's ID, nonce and server signing key. The plaintext
  token is **never saved** on an EmailDelivery row, returned in delivery
  history, or placed in the worker logs.
- Every provider request sends `Idempotency-Key: {delivery.id}`. Resend
  deduplicates matching sends in a limited time window. Definite HTTP 429
  responses retry at most three times on a short schedule; ambiguous
  network/timeouts, provider 5xx and provider 409 go to REVIEW instead
  of automatic resend.
- Only an explicitly FAILED job can be retried. For REVIEW, inspect the
  provider dashboard, resolve the outcome, and use a deliberate new
  send request only if safe. We do not claim exactly-once email delivery.
- ACCEPTED records the provider's message ID and acceptance timestamp,
  **not** a confirmed inbox-delivered timestamp. Bounce/delivery webhooks
  require signature verification and belong to production hardening.

## Security and scope

- Owner-only `GET .../email-deliveries`, `GET .../settings`,
  `POST .../parties/:partyId`, and `POST .../:deliveryId/retry|cancel`.
- The API derives `ownerId` from the current session. Public invitation
  links never grant permission to send email.
- Delivery history can contain contact emails: owner-only access and
  no-store caching should be enforced in production.
- Queueing the same `requestId` for the same party is idempotent. A
  second fresh request while one is queued/processing is rejected.
- Messages are simple and transactional: invite a party to an event.
  Bulk campaigns, scheduled reminders, tracking pixels, open/click telemetry,
  automated WhatsApp, cancellation notice emails and unsubscribe workflow
  are not included in Sprint 7.
- For high-volume operation, consider global provider rate-limit handling,
  distributed fairness, queue metrics, retention and GDPR data deletion
  policies before production.

## Important limitations

The provider may accept the email but the server may crash before recording
the response. Those records are intentionally REVIEW, not auto-retried.
This sacrifices automatic completion to avoid accidental duplicate sending.
Resend's idempotency-key protection is bounded in time; long-delayed manual
retries must be reviewed carefully.

Avoid logging raw email request bodies, private URLs, guest names or
provider responses. The sender domain must be verified with the provider
before enabling real sending.

## Ambiguous delivery gate

If any email request for a party is in REVIEW, the API rejects new sends to
that party and the UI disables the send button. A trusted operator must check
the email provider logs and reconcile the record before sending again. This
prevents an organiser from accidentally sending a duplicate while the previous
provider result is unknown. Sprint 8 can add a secured reconciliation flow with
provider lookup and separately audited operator decisions.
