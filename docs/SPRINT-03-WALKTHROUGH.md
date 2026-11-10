# Sprint 3 — Invitation design, publication and published-event revisions

## Outcome

An organiser can build an invitation for an existing event using three preset styles,
edit the invitation headline, message and accent colour, preview an opening envelope,
save a mutable draft, and publish explicit immutable versions.

They can also **edit a published event** or its sessions. Such changes are recorded in
event revision history. If a published invitation exists, event changes or further
design saves require explicit republishing to create a new invitation version.

## Architecture

```text
User ──owns──> Event ──1:1──> InvitationDesign (editable)
                  │
                  ├─1:N──> EventSession (editable while DRAFT/PUBLISHED)
                  ├─1:N──> EventRevision (append-only after event published)
                  └─1:N──> DesignPublication (immutable snapshots v1, v2, v3…)
```

Read the code in this order:

1. `apps/api/prisma/schema.prisma` and migration `20261109000300_design_and_revisions`.
2. `apps/api/src/modules/design/dto/save-design.dto.ts`: structured validation.
3. `apps/api/src/modules/design/designs.service.ts`: authorised draft save,
   immutable publish, publication history, and dirty status.
4. `apps/api/src/modules/events/events.service.ts`: edits to PUBLISHED events
   are transactional and recorded as event revisions; archived events are read-only.
5. `apps/web/src/lib/design.ts`: frontend contracts and presentation presets.
6. `apps/web/src/components/invitation-preview.tsx`: UI-only invitation renderer
   with a simple CSS envelope animation and reduced-motion support.
7. `apps/web/src/app/dashboard/events/[eventId]/design/page.tsx`: full editor.

## API endpoints (all require authenticated organiser)

| Method | Endpoint | Meaning |
|---|---|---|
| GET | `/api/v1/events/:eventId/design/templates` | Built-in templates |
| GET | `/api/v1/events/:eventId/design` | Working design + latest version + dirty |
| PUT | `/api/v1/events/:eventId/design` | Save structured mutable design |
| POST | `/api/v1/events/:eventId/design/publish` | Create next immutable snapshot |
| GET | `/api/v1/events/:eventId/design/publications` | List immutable versions |
| GET | `/api/v1/events/:eventId/design/publications/:version` | Read a specific version |
| GET | `/api/v1/events/:eventId/revisions` | Published-event history |

Existing PATCH/POST/DELETE session and event routes now allow PUBLISHED status and
record every change. Draft deletion and archival behave as in Sprint 2.

## How to run

```bash
git checkout feature/sprint-03-invitation-design
git pull origin feature/sprint-03-invitation-design
npm ci
npm run db:up
npm run db:generate
npm run db:migrate
npm run dev
```

Open `http://localhost:3000/dashboard`, choose an event and select
**Design invitation**. Try these flows:

1. Create a draft event with a session. Choose Botanical, personalise the text,
   save the design; publishing the invitation is blocked until the event is published.
2. Publish the event on its details page. Return to the designer, publish invitation v1.
3. Edit the published event, changing a venue or title. Refresh the designer; it
   should say that the published invitation needs republishing.
4. Publish v2 and preview v1 and v2 separately, verifying that v1 didn't change.
5. Use a different organiser account to try accessing the event or any version;
   all private API reads should refuse access.

## Verification

GitHub CI runs TypeScript, ESLint, Jest unit tests, migrated PostgreSQL integration
tests, and production builds. Verify browser flows locally as well.

## Intentional deferred scope

- Image uploads / asset storage / custom HTML templates.
- Secret per-party invitation links, guest-facing public page and guest lists: Sprint 4.
- RSVP states, attendance and capacity enforcement: Sprint 5.
- Delivery and notification of material changes: email/worker sprint.
- Advanced editor features such as reordering blocks, font uploads, animations beyond
  the envelope preview, design undo/redo and multi-user collaborators.

## Sprint 3 follow-up: saving designs, authentication and restore

- The draft-save request now explicitly sends **only** the four fields permitted by `SaveDesignDto` (`templateKey`, `headline`, `message`, `accentColor`). The editor API projects the same four editable fields plus a separate `isSaved` boolean, so database metadata like `eventId`, `id`, and timestamps never enter editable form state.
- `DesignsModule` imports `AuthModule` because its `SessionGuard` is exported from that module and requires `AuthService`. A Nest testing-module test verifies guard dependency injection, and validation tests reproduce the previously reported `property eventId should not exist` error.
- `POST /api/v1/events/:eventId/restore` returns an archived event to `PUBLISHED`, with owner checks and a serializable transaction. Archive and restore both generate revision records (`event.archived` and `event.restored`).
- The event details screen provides **Restore event** for archived events. Published invitation snapshots and event sessions remain intact; prior versions never get overwritten. After restoring, review and republish the invitation if you want to publish an updated snapshot.
- Invalid state transitions are rejected: only published events can be archived, only archived events can be restored, and archived events remain read-only until restored.
