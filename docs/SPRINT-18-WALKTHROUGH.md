# Sprint 18 — Organiser guest experience, seating and RSVP questions

This sprint extends existing guest CSV import, analytics, invitation design and check-in. It does not replace them.

## Implementation

### Organiser guest list

- Search by guest name, party label, contact email or phone.
- Filter by current RSVP state (attending/declined/pending).
- Advisory duplicate highlighting for matching guest names, shared contact
  email or phone; no automatic merging or deletion (families can share details).
- Select visible parties and request up to 25 private invitation links in
  one user-confirmed action. Requests are sequential and failed parties remain
  visible. Never publish invitation tokens in analytics exports.
- The existing CSV import and RSVP analytics remain available.

### Session-scoped seating

- Add tables with a name and 1–50 seats for a specific event session.
- Move confirmed RSVP attendees between tables or unassign them.
- Separate assignments for each session; the same guest may sit at
  different tables for a ceremony and reception.
- Enforce event isolation, confirmed attendance and per-table capacity
  within serializable PostgreSQL transactions, with retries on conflict.
- An attendee's old table assignment is removed automatically when their RSVP
  attendee record is replaced, preventing stale seats after corrections.
- Removing occupied tables is refused. Reducing capacity below occupancy is refused.
- Export seating to a protected, Excel-safe CSV. Printable browser view is
  available from the planning screen.
- Only organisers/co-organisers with MANAGE access may view or edit planning.

### Configurable RSVP questions

- Event-scoped free-text and single-choice questions (up to 20), with
  optional required-on-acceptance flag.
- Guests respond once per invitation party (not per individual guest). The
  UI says so explicitly.
- On submission, backend validates that answers belong to active questions
  on the same event, choices match configured options, required answers are
  present and no question is answered twice.
- Answers participate in the RSVP idempotency fingerprint; retries cannot
  accidentally save different answers under the same submission ID.
- Guests can review and edit answers before the existing RSVP deadline.
- Disabled questions disappear from the public form, but their existing
  answers remain available to authorised organisers in the answers CSV.
- Declined guest submissions clear question answers; past RSVP audit records
  preserve revision history under existing retention policy.
- No guest question/answer data is exposed to supervisors.
- Exports guard against CSV formulas, including answers starting with = + - @.

## Code map

- DB schema: apps/api/prisma/schema.prisma
- Migration: apps/api/prisma/migrations/20261205000100_event_planning/
- Backend: apps/api/src/modules/planning/
- RSVP integration: apps/api/src/modules/rsvp/rsvp.service.ts and
  apps/api/src/modules/rsvp/dto/submit-rsvp.dto.ts
- Planning UI: apps/web/src/app/dashboard/events/[eventId]/planning/page.tsx
- Guest list: apps/web/src/app/dashboard/events/[eventId]/guests/page.tsx
- RSVP guest UI: apps/web/src/components/rsvp-form.tsx
- Integration tests: apps/api/src/modules/planning/planning.integration.spec.ts

## Local test

From the project root, on the feature branch:

    npm ci
    npm run db:up
    npm run db:generate
    npm run db:migrate
    npm run typecheck
    npm run lint
    npm test
    npm run test:integration -w @inviteflow/api
    npm run build

1. Create a wedding with ceremony and reception sessions, invite two guests,
   publish the event and publish an invitation design.
2. Add a required dietary question and an optional single-choice question.
3. Open a private invitation, accept and complete the questions. Attempt to
   omit a required answer; the server must reject it.
4. View the organiser's answer CSV and verify a malicious formula-like string
   is safely prefixed. Disable a question; its answer remains in the export
   but is not requested for future RSVPs.
5. On the event planning page, add tables for each session. Assign one
   attending guest to a full table, then try to add another: it must fail.
6. Confirm table assignments for different sessions remain independent.
7. Correct/change an RSVP: stale assignment rows must not remain attached to
   replaced attendee records.
8. Confirm a supervisor cannot open planning/answer endpoints, and a different
   organiser cannot modify another event's tables or questions.
9. Search guests, filter by RSVP state, review duplicate warnings and bulk
   request links for a small batch; check individual private links.
10. Test full export and the print layout using a typical desktop browser.

## Scope and tradeoffs

This is a table-list planner, not drag-and-drop floor-plan rendering. Its
normalised assignments give us stable data for an eventual visual editor.
Questions are party-level; attendee-specific dietary/allergy information
requires a follow-up design if that granularity is essential. We avoid
collecting health details unnecessarily.

All RSVP answer exports contain personal information. Restrict access,
retention and sharing; use local deletion of exported CSV files when no
longer needed. Initial operational limits (20 questions/event, 150
tables/event, 50 seats/table, 25 bulk links/action) are intentional.

Sprint 19 remains the final feature/launch-readiness sprint. Live delivery,
Twilio opt-out, security, monitoring, data protection, accessibility and
deployment smoke tests are still required before public launch.
