# ADR-005 — Party-scoped RSVP engine, concurrency and idempotency

**Status:** Accepted as Sprint 5 baseline.

## Domain

Each `GuestParty` has **zero or one current `Rsvp`**. The response is ATTENDING or
DECLINED and holds an incrementing revision. If attending, its `RsvpAttendee`
records represent specifically confirmed named guests or named plus-ones.
Each attendee has one or more `RsvpSessionAttendance` rows for the selected
ceremony/reception/etc. Declines contain no attendees and consume no seats.

An append-only `RsvpHistory` row records each successful client request with
a UUID submission key, a SHA-256 hash of the normalised request, the revision,
and the response snapshot. The same key with an identical payload returns the
previous result; reuse with different content fails. This protects against
network retries and accidental double-clicks, even after later edits.

## Capacity

Only confirmed individual attendees consume the overall event cap (each counted
once per event). For each session, an attendee consumes one seat if they selected
that session. Unnamed seats or unused plus-one allowances consume no capacity.

**All validations and writes occur inside a PostgreSQL serializable transaction.**
The service counts currently accepted seats belonging to other parties before
replacing the current party's RSVP. Prisma `P2034` serialization conflicts
are retried; rejected seats result in HTTP 409. The retry uses the same
submission key. `expectedRevision` provides optimistic concurrency so
two different answers cannot silently overwrite each other.

Example: a party with two named guests, allowance of three, and ceremony-only
eligibility can confirm those two people plus one named extra. Their three
confirmations count toward the event capacity and three ceremony seats, but do
not consume any reception seats.

## Security and session eligibility

- No guest account is required. Private invitation token is supplied only in
  the POST body, verified against the current invitation, and never logged.
- Revoked invitations, archived/draft events and an expired RSVP deadline reject
  mutation; the guest-facing endpoint returns no contact details or organiser IDs.
- Selected sessions must belong to the currently published event, be eligible
  for that party, be present in the invitation's pinned publication snapshot,
  and not have already started.
- Named guest IDs must belong to the invited party; extra attendees must have
  distinct names and respect the stored allowedSeats value.
- Guest names/seat allowances/eligibility cannot be edited after an RSVP has
  been submitted; a deliberate organiser correction flow will be added in
  Sprint 6. Contact information can still be updated.
- Published event/session capacity may not be reduced below confirmed numbers.
  A session with a confirmed RSVP cannot be deleted.
- The guest can revise their own party's current response before the deadline.
  Each change increments revision and leaves an audit record.

## Scope and trade-offs

- The guest can decide who attends which eligible sessions. RSVP status is
  party-scoped, but members can independently be marked attending/not attending.
- An organiser overview lists party response states, confirmed guest totals
  and per-session accepted counts.
- No automated message delivery, registration, payment, seating chart, dietary
  preference collection, waiting list or guest email verification is included.
- Public links are bearer credentials: anybody holding a link can update that
  party's RSVP. Rate limits and token entropy help but cannot prevent intentional
  sharing; organisers can revoke/reissue links.
- Ticket/guest check-in, organiser corrections, comprehensive analytics and CSV
  export are deferred to Sprint 6. More fine-grained permissions and audit
  retention policy should be resolved before public launch.

## Plus-one policy clarification

The number of additional unnamed invitee places is fixed by
`allowedSeats - namedGuests.length`. A named guest declining does not automatically
turn that guest's named seat into another plus-one slot. Both the API and guest
form enforce this limit, while still permitting a named guest to decline any
eligible session.
