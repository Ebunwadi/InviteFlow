# InviteFlow Sprint 6 — Analytics, exports and organiser corrections

## Outcome

An organiser can view RSVP insights across an event, export two useful CSVs,
and correct a party's current response with a required reason and preserved audit
history. All features are organiser-only. The invitation's own guest RSVP flow
remains available and continues to enforce the same capacity limits.

## Read the code in this order

1. `apps/api/prisma/schema.prisma` and migration
   `20261111000200_rsvp_corrections`.
2. `apps/api/src/modules/rsvp/dto/correct-rsvp.dto.ts`: correction contract
   and strict validation.
3. `apps/api/src/modules/rsvp/rsvp.service.ts`: shared capacity checks,
   serializable correction transaction, audit and revision comparisons.
4. `apps/api/src/modules/rsvp/rsvp-reports.service.ts`: owner-scoped report
   projections and two CSV formats.
5. `apps/api/src/modules/rsvp/rsvp-csv.ts`: safe CSV and formula sanitisation.
6. `apps/api/src/modules/rsvp/rsvp.controller.ts`: protected routes.
7. `apps/web/src/app/dashboard/events/[eventId]/analytics/page.tsx`: summary,
   occupancy bars, activity chart, CSV download and correction entry points.
8. `apps/web/src/components/rsvp-correction-form.tsx`: attendee-by-session
   editor, reason, optimistic revision and requestId.
9. Unit and real PostgreSQL integration tests under `apps/api/src/modules/rsvp`.

## Getting started

```bash
git fetch origin
git checkout feature/sprint-06-analytics-and-corrections
git pull origin feature/sprint-06-analytics-and-corrections
npm ci
npm run db:up
npm run db:generate
npm run db:migrate
npm run dev
```

Keep your previous `apps/api/.env` settings. No new secrets are required, but
the Sprint 6 database migration **is required** to create correction records.

Open an event and choose **Analytics & exports**. The same link is also on the
**Manage guests** page.

## Demo / local acceptance

1. Create a published event with a ceremony capacity of 2 and a reception
   capacity of 3. Publish an invitation design and create two guest parties.
2. Share a private link and have a guest RSVP for the ceremony.
3. Go to **Analytics & exports**: see response rate, confirmed people,
   seat usage per session and recent activity. The counts should agree with
   **Manage guests** and the organiser home page.
4. Download **Guest parties CSV**. It should contain all parties including
   pending and declined, plus contact fields and seat allowances.
5. Download **Confirmed attendees CSV**. It should include only accepted
   individuals with the session(s) they will attend.
6. From the party response table, select **Correct RSVP**. Change the accepted
   session, provide a clear reason, and save. The revision increments, occupancy
   updates and the audit reason is available when reopening that party.
7. Try correcting a response beyond a session's remaining capacity. The API
   must reject the change; the old RSVP and the audit history remain unchanged.
8. Test two browser tabs: make a correction in one and submit a stale revision
   in the other; expect a conflict, not an overwrite.
9. Try another organiser account with the same event/party URL: all analytics,
   exports, correction details and mutations must be unavailable.
10. Archive the event, verify correction controls are disabled, then restore it.

## API routes (session cookie and SessionGuard)

| Method | Route | Meaning |
|---|---|---|
| GET | `/api/v1/events/:eventId/rsvps/summary` | Existing Sprint 5 overview |
| GET | `/api/v1/events/:eventId/rsvps/analytics` | Response and capacity insights |
| GET | `/api/v1/events/:eventId/rsvps/export/parties` | Download all party response records |
| GET | `/api/v1/events/:eventId/rsvps/export/attendees` | Download confirmed individuals |
| GET | `/api/v1/events/:eventId/rsvps/parties/:partyId` | Current RSVP and recent correction history |
| POST | `/api/v1/events/:eventId/rsvps/parties/:partyId/corrections` | Audited, revision-checked correction |

### Correction JSON example

```json
{
  "requestId": "4cf1f871-35bb-46d4-9f28-3086f1600b64",
  "expectedRevision": 1,
  "status": "ATTENDING",
  "attendees": [
    {
      "guestId": "00000000-0000-4000-8000-000000000001",
      "name": "Ada Okafor",
      "sessionIds": ["00000000-0000-4000-8000-000000000002"]
    }
  ],
  "reason": "The guest contacted us and confirmed their new session."
}
```

IDs above are illustrative. The event owner and actor are inferred from the
authenticated cookie, not accepted from the body. For a declined response,
send `status: "DECLINED"` and `attendees: []`.

## Intentional exclusions

No scheduled email or WhatsApp delivery, guest check-in, payments, seating plans
or automated guest notifications are implemented in Sprint 6. Production
hardening and retention policies remain future work.

## Response activity chart improvements

The response activity chart now has an explicit **Number of actions** vertical
axis, counts written above each daily bar, and an always-visible legend:
green = guest RSVP submissions (including revisions), rose = organiser
corrections. The two series are stacked so the total bar height is the day's
combined **actions**. Zero-activity days show no bar instead of a misleading
minimum-height green line.

Click/tap/focus a date column to view its full UTC date and exact series
counts in the breakdown panel. The chart scrolls horizontally on small
screens, and every column has an accessible label/tooltip. These are
**actions**, not distinct responding guests: the same guest party may submit
several updates in the 14-day window. Headline response-rate and party-count
cards continue to use each party's **current** RSVP.
