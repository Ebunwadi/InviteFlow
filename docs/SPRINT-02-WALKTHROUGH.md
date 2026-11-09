# Sprint 2 — Event management: engineering walkthrough

## Outcome
An authenticated organiser can create an event, set its category and IANA timezone, update event details, add/edit/remove ceremonies or sessions, publish a completed draft, archive a published event and delete unused drafts. The dashboard lists only that organiser's events.

## Read this code in order
1. `apps/api/prisma/schema.prisma` — the `Event`, `EventSession`, `EventType`, and `EventStatus` models.
2. `apps/api/prisma/migrations/20261108000200_events_and_sessions/migration.sql` — the actual PostgreSQL tables, enum values, ownership relation, indexes and constraints.
3. `apps/api/src/modules/events/dto/` — request validation; malformed data is rejected by the existing global `ValidationPipe`.
4. `apps/api/src/modules/events/event-validation.ts` — timezone, explicit UTC-offset timestamp and session window checks.
5. `apps/api/src/modules/events/events.service.ts` — ownership, persistence and lifecycle transitions.
6. `apps/api/src/modules/events/events.controller.ts` — all endpoints sit behind the existing `SessionGuard`.
7. `apps/web/src/components/organiser-shell.tsx` — shared client-side session UX; **not** a server security boundary.
8. `apps/web/src/components/event-form.tsx`, `session-form.tsx` — controlled forms and ISO date conversion.
9. `apps/web/src/app/dashboard/page.tsx` and `dashboard/events/` — event list, new event screen and event editor.

## The ownership rule (IDOR prevention)
`SessionGuard` loads the current user from the HttpOnly session cookie, and the controller passes `req.user.id` to the service. It never trusts a client-supplied `ownerId`.

Reads use `findFirst({ where: { id: eventId, ownerId } })`. Mutations use guarded predicates in `updateMany`, `deleteMany` and event-session relation filters, including `status: 'DRAFT'` where appropriate. Missing/inaccessible resources return 404 instead of leaking their existence.

## Lifecycle and business rules

```
DRAFT --publish (requires >= 1 session, valid RSVP deadline)--> PUBLISHED --archive--> ARCHIVED
    |                                                             
    +--delete (draft only)                                         
```

* A draft is mutable. Publishing stamps `publishedAt` and blocks subsequent edits, pending a design-publication/revision system in Sprint 3.
* Publish is guarded by a PostgreSQL transaction and a conditional status update. The session eligibility check is intentionally basic; concurrent session edits and publish can still race at the boundary. Add row locking or serializable retries before public use.
* A published event can be archived, but archived events cannot be edited in this sprint.
* Draft deletion cascades to that draft's sessions.
* Timezones are validated using the Node runtime's IANA/ICU support. API timestamps **must include `Z` or an offset**, to avoid server-local ambiguity.
* `datetime-local` values are now interpreted in the **selected event timezone**, rather than the organiser's device timezone. We use `Intl.DateTimeFormat` to convert to UTC before sending the API an explicit timestamp; DST gaps/overlaps are reported instead of silently picking the wrong instant.
* The timezone field offers six popular IANA zones and an Other choice with a manual IANA zone input.
* Choosing OTHER as a celebration type reveals a required custom type name, persisted as `events.custom_type`; existing OTHER drafts must supply one before updating.
* RSVP deadline is optional, but if set, publishing rejects it when it is on or after the earliest session's start.
* Capacity values must be positive integers. Enforcing capacity against actual RSVP attendees is Sprint 5.

## Endpoints (`/api/v1` prefix)

| Method | Route | Purpose |
|---|---|---|
| GET | `/events` | List only my events, with session counts |
| POST | `/events` | Create draft |
| GET | `/events/:eventId` | Get one owned event with sessions |
| PATCH | `/events/:eventId` | Update owned draft |
| DELETE | `/events/:eventId` | Delete owned draft |
| POST | `/events/:eventId/publish` | Publish draft with a session |
| POST | `/events/:eventId/archive` | Archive published event |
| POST | `/events/:eventId/sessions` | Create a session on a draft |
| PATCH | `/events/:eventId/sessions/:sessionId` | Edit an owned draft session |
| DELETE | `/events/:eventId/sessions/:sessionId` | Remove an owned draft session |

### Example create event

```json
{ "title": "Our Wedding", "type": "WEDDING", "timezone": "Africa/Lusaka", "description": "Please celebrate with us", "capacity": 120 }
```

### Example create session

```json
{ "title": "Ceremony", "startsAt": "2027-04-10T14:00:00+02:00", "endsAt": "2027-04-10T15:00:00+02:00", "venueName": "Garden Venue" }
```

## Run locally

```bash
# from the monorepo root, after git pull and npm ci
npm run db:up
npm run db:generate
npm run db:migrate
npm run dev
```

Then register/login if needed, visit `http://localhost:3000/dashboard`, create an event, add a session, publish and review read-only behaviour.

### Tests and CI

```bash
npm run typecheck
npm run lint
npm test
npm run test:integration -w @inviteflow/api  # requires a running, migrated local PostgreSQL
npm run build
```

CI now starts a disposable PostgreSQL service, applies migrations, runs unit tests and executes a database-backed integration scenario. Unit tests validate ownership calls, bad dates and lifecycle rules; database tests verify real relations and permissions.

## Deferred intentionally
- Invitation design templates and revisions (Sprint 3)
- Guest parties and invitation links (Sprint 4)
- RSVP/real capacity enforcement (Sprint 5)
- A richer daylight-saving overlap resolver (currently users must select an unambiguous time)
- Public URLs, search indexing and visibility; event publishing here is **internal status**, not a public share page
- Comprehensive concurrent publishing and full HTTP E2E testing
