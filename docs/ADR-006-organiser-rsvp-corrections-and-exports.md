# ADR-006 — Audited organiser corrections and private attendance exports

**Status:** Sprint 6 implementation baseline.

## Why

Sprints 4–5 allowed a party to reply through its own private invitation link.
Organisers also need a way to correct a reported mistake (for example, a guest
phones to change attendance) without losing the historical record or silently
overbooking the event.

## Correction contract

`POST /api/v1/events/:eventId/rsvps/parties/:partyId/corrections`

- Requires a valid organiser session. The API derives the owner from
  `req.user.id`; the request **does not accept an actorId or ownerId**.
- The event must belong to that owner and be `PUBLISHED`; archived events
  are read-only until restored.
- Request body requires `requestId` (UUID), `expectedRevision`, `status`,
  attendee/session choices and a meaningful `reason` (10–500 characters).
- Named attendee IDs must belong to this guest party. Plus-one count is limited
  by `allowedSeats - namedGuestCount`; selected sessions must belong to the
  event and be explicitly eligible for the party.
- Capacity checks are **the same** as guest RSVP checks for the overall event
  and every selected session. All checks and RSVP replacement occur under a
  PostgreSQL **serializable** transaction with serialization-retry handling.
- Unlike guest submissions, deliberate organiser corrections may change
  historical attendance after the original deadline or session start. They
  **do not bypass seat capacity**, and they do not send automatic notifications.
- `expectedRevision` ensures the organiser doesn't silently overwrite
  changes made in another tab. If the client retries exactly the same
  `requestId` + payload, it gets the same stored result.
- An append-only `RsvpCorrection` row records the actor ID, reason, old/current
  snapshots, revision, idempotency hash and timestamp in the same transaction.
  Guest-initiated `RsvpHistory` is preserved separately.
- Deleting a responded party is now forbidden through the organiser API,
  protecting confirmed reservations and related history from accidental loss.
  Contact details can still be edited; changes to named guests and seat
  allowances after a response remain intentionally restricted.

## Reporting and exports

- `GET .../rsvps/analytics` returns response rate (responded **parties** /
  invited **parties**), confirmed attendees, event/session capacity usage,
  correction count, and daily guest-submission/correction activity for the
  previous 14 UTC days (activity bounded to 5,000 of each source).
- Response activity counts submission **actions**, including a guest updating
  an RSVP. It is not a cumulative count of distinct invited parties.
- `GET .../rsvps/export/parties` exports one row per party (including pending
  or declined), named guests, allowance, contact information and eligible
  sessions.
- `GET .../rsvps/export/attendees` exports accepted individuals only, their
  party, named/plus-one classification and selected sessions.
- Both downloads require the organiser's own authenticated session. Responses
  use CSV content type, Content-Disposition attachment and Cache-Control
  private/no-store. No unauthenticated CSV or other data export is provided.
- Every CSV field is always quoted and safely escaped. Values that resemble
  spreadsheet formulas (including prefixed whitespace followed by =, +, -, @)
  are prefixed with an apostrophe to avoid formula execution in Excel/Sheets.
- CSVs **contain personal data**; users should store and share them securely.

## Trade-offs and deferred work

- An organiser may correct attendance, not rewrite named invitations or guest
  identity records after a response. More complex roster changes should get a
  separate audited workflow in a later iteration.
- Audit is append-only through current application APIs; privileged DB
  administrators can still alter rows. Database-level triggers or append-only
  roles may be introduced before production.
- Correction updates are visible to guests on their next invitation visit, but
  automated notices are deferred to Sprint 7; there is no guest confirmation email.
- Analytics deliberately avoid guessing response totals from the raw history:
  headline counts use the **current RSVP**. The 14-day chart tracks **activity**.
- GDPR retention, deletion/rectification policy, export access logging,
  pagination for very large guest lists and full accessibility/browser audits
  are scheduled for production-readiness planning.
