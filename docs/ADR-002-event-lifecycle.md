# ADR-002 — Owner-scoped events, draft publishing and sessions

**Status:** Accepted for the Sprint 2 development baseline.

## Context
InviteFlow needs weddings, birthdays and other event types, each with multiple sessions (ceremony, reception, etc.). A logged-in organiser must not be able to access another organiser's data by changing an event URL or session ID.

## Decisions
- Store `Event.ownerId` as a foreign key to User; store EventSession as a child with cascading deletion.
- Build event APIs as a modular NestJS module inside the existing monolith; avoid new services or dependencies.
- Protect every route with `SessionGuard`, derive owner ID from the session, and scope queries and writes to that owner.
- Use states `DRAFT`, `PUBLISHED`, `ARCHIVED`; only `DRAFT` is editable in Sprint 2. Require one session to publish.
- Use an opaque random suffix on generated slugs to avoid title collisions; do not expose public pages yet.
- Store all session timestamps as PostgreSQL timestamptz UTC instants, with an IANA event timezone for display.
- Start with an event + sessions dashboard, not a full freeform invitation builder.

## Consequences and known tradeoffs
- 'Published' is an internal lifecycle state until Sprint 3 introduces immutable design publications, so the UI makes that distinction explicit.
- Event edits after publishing require a future revision mechanism; this deliberately prevents silent changes to already issued invitations.
- The current browser form interprets `datetime-local` in the user's device timezone rather than the event timezone. Add explicit zone-aware local-time editing and DST checks before use across time zones.
- Conditional writes prevent stale status transitions; concurrent session creation and publishing still need stronger transactional coordination before high traffic.
- Session-level RSVP eligibility and capacity handling wait for Sprint 4–5.

## Follow-up decision: published-event revisions (accepted for Sprint 3)

An organiser must be able to modify a published event. Preserve the published version previously shared, record who changed which details, and expose the latest revision when invitations are refreshed. When guests exist, material changes to dates or venues should be flagged for guest notification rather than silently changing details. Sprint 2 deliberately retains read-only published events until this mechanism exists.
