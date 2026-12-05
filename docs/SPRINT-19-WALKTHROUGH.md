# Sprint 19 — Operations, event-day contingency and final feature freeze

**Purpose:** Finish feature development before the full, hands-on
InviteFlow acceptance test and deployment planning.

**Branch:** feature/sprint-19-final-launch-readiness

## Scope delivered

### Unified operational visibility

The organiser/co-organiser event workspace now links to
"Operations & reports". This secured console queries event-scoped job
statuses for:

1. Individual invitation emails
2. 48-hour email QR-pass sends
3. Organiser reminder/update campaigns
4. SMS QR-pass links
5. WhatsApp QR-pass links

It also shows actual Twilio delivery receipts separately: Twilio
ACCEPTED is not equivalent to SENT/DELIVERED/READ.

Issue review lists safe, limited metadata: party label, channel,
status, error code and event time; **never invitation URLs, pass
codes, token hashes, provider credentials or recipient contact data**.
The dashboard displays a small, recent window of exceptions (not a
complete log) and counts all matching jobs. A manual refresh loads
fresh information.

Only **definitively FAILED individual invitation emails** can be
requeued from this screen, with organiser confirmation and the
preexisting backend guard. Uncertain REVIEW results are never
automatically retried; an administrator must first check the provider
to avoid duplicated private invitations. Automated retries for SMS,
WhatsApp, pass-email and campaigns are intentionally absent.

The CSV operational report contains aggregate status counts, phone
delivery-receipt totals and confirmed/check-in counts by session,
without guest contact data.

**Limitation:** "Worker enabled" means the configured environment
flag is set, not that a worker process is healthy. Production
heartbeat/alerting must come from actual infrastructure monitoring.

### Emergency roll-call fallback

From Gate check-in or Guest roster, authorised staff can open
"Emergency paper roll call":

- Select one session from the event's sessions.
- Load the contact-free list of currently confirmed attendees,
  with party labels and existing check-in timestamps.
- Print the sheet **before** a network outage.
- During the outage, make provisional marks on paper.
- When internet returns, reconcile each provisional entry via the
  existing authorised QR-code or special-code lookup/admit flow.

The sheet is scoped by the central event ROSTER permission check and
contains no guest email, phone, token, QR secret or special code.
There is no browser-local permanent storage or offline admission
API. Staff must secure and destroy printed lists after use.

**Important:** This is an **offline paper contingency**, not a
fully offline multi-device scanner. It cannot verify a guest's pass
during the outage. A tick on paper never counts as a digital check-in
or overrides server-side eligibility, anti-replay, capacity or entry
window checks.

### Invitation designer finishing pass

- Desktop-width and 390px mobile-width design-preview controls.
- Keyboard-accessible, semantically named preview switches.
- Clearer separation between a historical published design and the
  current draft.
- Replaced stale publishing copy with accurate instructions for
  obtaining/reissuing the guest's private invitation link.

### Regression/security coverage

- PostgreSQL integration tests cover organiser-only operations and
  CSV formulas, no contact/credential leakage, FAILED vs REVIEW
  response categorisation, and cross-tenant denials.
- Existing gate integration test now checks supervisor-authorised
  emergency roll call, no contact information or raw token exposure,
  outsider rejection, session isolation and updated entry state.

## Code map

- apps/api/src/modules/operations/
  - event-operations.service.ts
  - event-operations.controller.ts
  - event-operations.module.ts
  - event-operations.integration.spec.ts
- apps/api/src/modules/check-in/check-in.service.ts
- apps/api/src/modules/check-in/check-in.controller.ts
- apps/api/src/modules/check-in/check-in.integration.spec.ts
- apps/web/src/app/dashboard/events/[eventId]/operations/page.tsx
- apps/web/src/app/dashboard/events/[eventId]/check-in/roll-call/page.tsx
- apps/web/src/app/dashboard/events/[eventId]/check-in/page.tsx
- apps/web/src/app/dashboard/events/[eventId]/roster/page.tsx
- apps/web/src/app/dashboard/events/[eventId]/design/page.tsx
- apps/web/src/app/dashboard/events/[eventId]/page.tsx

**No database migration required for this sprint.** We read existing
delivery states and check-in records.

## Local validation

From the repository root:

    git fetch origin
    git switch --track origin/feature/sprint-19-final-launch-readiness
    npm ci
    npm run db:up
    npm run db:generate
    npm run db:migrate
    npm run typecheck
    npm run lint
    npm test
    npm run test:integration -w @inviteflow/api
    npm run build
    npm run dev

The project is intentionally not production-certified by passing CI.
The full manual QA suite is in docs/RELEASE-ACCEPTANCE-CHECKLIST.md.

## Production launch gates

- Real SMTP/Resend/Gmail and Twilio Verify/Messaging callback testing.
- Approved Twilio WhatsApp template and verified sender identities.
- Twilio Advanced Opt-Out, STOP/START and blocked-recipient 21610.
- Managed PostgreSQL TLS, encrypted backups, tested restore/rollback.
- Staging environment with HTTPS, secure cookies and domain config.
- GDPR privacy notices and data retention / deletion rules for guest
  names, phone numbers, RSVP special-category answers, exports, audit.
- Rate limits, callback signature verification, CSRF/origin/cookie
  configuration and penetration/accessibility testing.
- External error monitoring and worker heartbeat/queue alerts.
- Event-day operational test under temporary internet loss.

After Sprint 19, **freeze feature work**, run full acceptance testing
and fix defects on a release-candidate branch, then plan deployment.
