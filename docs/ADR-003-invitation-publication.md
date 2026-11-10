# ADR-003 — Immutable invitation publication and editable published events

**Status:** Accepted as the Sprint 3 development baseline.

## Decisions

1. There is one editable `InvitationDesign` per organiser-owned event. The design stores only a
   known template key, headline, plain-text message, and validated accent colour. No raw
   HTML, script, or arbitrary CSS is accepted from event organisers.
2. Three templates are shipped as a fixed, version-controlled catalogue:
   `botanical`, `modern`, and `evening`. Additional templates may eventually be stored
   as governed metadata, but arbitrary executable templates are out of scope.
3. `Event.status = PUBLISHED` means **event lifecycle published**, not immutable event
   data. Organisers can amend an active published event and its sessions.
4. Every published-event data mutation increments `Event.contentRevision` and inserts
   an append-only `EventRevision` snapshot within a PostgreSQL transaction. Ownership
   and optimistic revision checks still apply.
5. A **design publication** has its own lifecycle. When an organiser explicitly publishes
   the invitation, the API stores a full immutable `DesignPublication.snapshot` of the
   event, sessions, and structured design. `Event.designVersion` increments atomically.
6. Saving a working design never modifies a prior publication. Editing an event after a
   design publication marks the invitation as needing republishing; it does **not** quietly
   rewrite what guests may have received.
7. The API keeps the history/private publication reads organiser-scoped. Sprint 4 will
   reference a specific publication version in a secret per-party invitation link.

## Examples

- Organiser publishes invitation **v1** with a ceremony on Saturday, 2 PM.
- They change the venue to a new address: the event remains PUBLISHED, and
  `event_revisions` gains one revision with the new details.
- The designer warns **Changes pending republishing**.
- Organiser publishes invitation **v2**, which includes the new venue.
- **v1** remains unchanged, allowing us to show what was originally communicated.

## Safety and trade-offs

- Publications are immutable through the application APIs; physical database edits by an
  administrator are outside this guarantee. A future migration could enforce append-only
  writes at the database privilege/trigger level.
- Concurrency uses PostgreSQL transactions, optimistic `contentRevision`, and a
  serializable isolation level for published-event edits. Concurrent conflicting edits
  return a conflict and ask the organiser to retry.
- Initial invitation assets are entirely CSS/structured text. Image uploading, storage,
  image scanning and guest-shared links are out of scope.
- No public guest endpoints yet. Publishing a design does not send any invitations.
- Guest notification delivery is deferred to the messaging sprint, so republishing
  clearly requires deliberate action rather than silently notifying anyone.
- Event revision history includes the latest state, not a field-by-field diff.

## Reversible archival (Sprint 3 follow-up)

Archiving an event is **reversible**. The organiser can restore an archived event to
`PUBLISHED` without deleting its design, sessions, prior published invitation snapshots,
or original `publishedAt` timestamp. Both state transitions are recorded as append-only
revisions within transactions, incrementing `contentRevision`. After restoration,
republishing the latest invitation is an explicit decision; older snapshots never change.
Archived events cannot be modified while archived, and other organisers cannot restore them.
