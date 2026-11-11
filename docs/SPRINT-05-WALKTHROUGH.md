# Sprint 5 — RSVP engine, attendee decisions and event capacity

## Outcome

A guest can open their private invitation without signing in, choose Attending
or Unable to attend, select named invitees and plus-ones within the party's
allowed seat count, choose applicable sessions per person, and submit.

The submission saves a party-scoped current response, session attendance rows
and an immutable idempotency/audit record inside a single database transaction.
Guests can update their answer before the RSVP deadline. The organiser sees an
RSVP overview on the Manage Guests page.

## Data flow

```text
Private Invitation URL
        |
        v
POST /api/v1/public/invitations/resolve    (display safe party + sessions)
POST /api/v1/public/rsvp/status            (existing response/revision)
        |
        v
Choose attendees + session(s) per person
        |
        v
POST /api/v1/public/rsvp
     token, submissionId, expectedRevision,
     status: ATTENDING | DECLINED,
     attendees: [{guestId?, name, sessionIds}]
        |
        v
Validate bearer token + event/deadline + seats/eligibility
        |
        v
Serializable PostgreSQL transaction
  -> compare expected revision / idempotency receipt
  -> check event and per-session confirmed capacities
  -> replace current RSVP and attendee attendance rows
  -> insert immutable RsvpHistory receipt
        |
        v
Response revision + confirmation message

Authenticated organiser:
GET /api/v1/events/:eventId/rsvps/summary
        |
        v
Responded/pending/declined parties and confirmed seats by session
```

## Code reading order

1. `apps/api/prisma/schema.prisma`, migration `20261111000100_rsvp_engine`.
2. `apps/api/src/modules/rsvp/dto/submit-rsvp.dto.ts`: validated request contract.
3. `apps/api/src/modules/rsvp/rsvp.service.ts`: token validation, idempotency,
   capacity and transaction logic. This is the core of the sprint.
4. `apps/api/src/modules/rsvp/rsvp.controller.ts`: public throttled submit and
   status endpoints, plus protected organiser overview.
5. `apps/web/src/components/rsvp-form.tsx`: attendance/plus-one editor.
6. `apps/web/src/components/public-invitation.tsx`: guest flow.
7. `apps/web/src/app/dashboard/events/[eventId]/guests/page.tsx`: organiser overview.
8. `apps/api/src/modules/rsvp/rsvp.integration.spec.ts`: PostgreSQL capacity,
   idempotency and security tests.

## Local setup

```bash
git fetch origin
git checkout feature/sprint-05-rsvp-engine
npm ci
npm run db:up
npm run db:generate
npm run db:migrate
npm run dev
```

Use the stable `INVITATION_LINK_SECRET` from Sprint 4. No additional secret or
third-party service is required. Avoid committing `.env` files.

## Practical browser walkthrough

1. Log in as an organiser, make an event with a ceremony and reception, and
   give each a capacity. Publish the event and invitation design.
2. In **Manage guests**, add a family with two named guests and three allowed
   seats; select ceremony-only eligibility.
3. Generate the private party link; open it in an incognito window.
4. RSVP with one named guest and one plus-one. Only the ceremony should be
   available. Confirm that the organiser sees two accepted ceremony seats.
5. Reopen the link: the current answer should load. Change the attendance;
   the revision increments and the dashboard reflects the updated totals.
6. Try to exceed the session capacity with another party; expect a clear
   capacity warning, not an overbooking.
7. Decline: the party's accepted seats are freed. A different party can now
   confirm those seats.
8. Revoke a link, archive an event or pass its RSVP deadline: new submissions
   should be rejected.
9. Verify that changing named guests or allowed seats is blocked after an RSVP
   unless the correction workflow has been implemented in Sprint 6.

## Concurrency and retry rules

- Every client submission includes a UUID `submissionId` and current
  `expectedRevision` (0 for a first response).
- Retrying a request with the same ID and same answers returns the original
  receipt; using that ID with changed answers returns a conflict.
- Transactions use serializable isolation with retry for serialization
  conflicts. A retry is **not** permission to exceed capacity.
- A stale expected revision returns HTTP 409, prompting the guest to reload.
- The browser reuses an ID on network failure and generates a new one after
  the user edits answers.
- Test with a second party and concurrent submissions as part of local QA.

## Deferred

- Organiser edits to confirmed RSVP attendee details, overrides and notes.
- Export/analytics/correction flows (Sprint 6).
- Automated email/notification workflow (Sprint 7).
- Production-grade retention, accessibility audit and monitoring (Sprint 8).

## Sprint 5 organiser dashboard follow-up

The organiser home page now shows live counts instead of leftover placeholders.
`GET /api/v1/events/overview` uses the authenticated session and performs three
database counts scoped by the current `ownerId`:

- `eventCount`: all events owned by the organiser (any lifecycle status).
- `invitedGuests`: named `Guest` records across those events. Unnamed plus-one
  allowances do not count as invited people.
- `rsvpResponses`: guest parties with a current RSVP, whether attending or declined.
  A party's repeated edits still count as **one** response.

The home page refreshes these totals on navigation/reload, keeps the event list
available if the aggregate request fails, and shows the actual API error rather
than a misleading "Available in Sprint" message.

The new unit and real-PostgreSQL integration tests confirm the aggregation
does not include another organiser's events, guests or responses.
