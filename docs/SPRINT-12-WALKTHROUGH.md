# Sprint 12 — Co-organiser and Supervisor Role-Based Access

**Status:** Draft PR #12. Sprint 11 has been merged into main.
**Target:** Event-scoped least privilege. Check-in scanning belongs to Sprint 13.

## Roles and access

| Feature | Organiser (owner) | Co-organiser | Supervisor |
| --- | --- | --- | --- |
| Edit/publish/archive event and sessions | Yes | Yes | No |
| Edit invitation design, guest parties, RSVP corrections | Yes | Yes | No |
| Queue and manage invitation emails | Yes | Yes | No |
| View analytics and export contact/RSVP CSV | Yes | Yes | No |
| Edit email templates | Yes | Yes | No |
| Invite/replace/remove co-organisers | Yes | No | No |
| Invite/revoke supervisors | Yes | Yes | No |
| View invited guest names, accepted names and RSVP status | Yes | Yes | Yes |
| Scan QR / enter fallback code | Future Sprint 13 | Future Sprint 13 | Future Sprint 13 |

Role scope is **per event**, not global. A user may be a co-organiser
on one event, a supervisor on another and an organiser of their own events.

**No team member is automatically granted access upon invitation.**
A secure link must be explicitly accepted by the intended account owner.

## Create an invite (organiser / co-organiser)

1. The person being invited first **registers their own InviteFlow account**,
   signs in and verifies their email address. No passwords are shared.
2. Open the event from Dashboard → **Event team**.
3. Enter their registered email address. The organiser may choose
   Co-organiser or Supervisor; a co-organiser can choose **only Supervisor**.
4. Click **Create invitation**. The API creates a **PENDING** membership and
   returns a signed link. Copy it and privately share with the recipient.
   The link is shown only at creation time, not in the team list.
5. Recipient opens the private link in the same browser where they are
   signed in, and explicitly clicks **Accept team invitation**.
   If they need to sign in, open the login page in another tab so the
   pending URL fragment stays in the original tab.
6. Upon accepting, the membership becomes **ACTIVE**. The invited user now
   sees the event on their dashboard and can access only their permitted views.
7. An organiser (or co-organiser for supervisors only) can click **Revoke**
   on any pending/active member. The role immediately becomes REVOKED.
8. To replace a missing/expired invitation, repeat step 3–4. This issues a
   new nonce and hash. Any older link becomes invalid.

An invite expires after **seven days**, is bound to one registered user,
and is validated against a domain-separated HMAC plus its DB hash.
The token travels in a URL fragment (`#token=...`), not a server GET.
Opening the URL does **not** accept a role; a deliberate POST click does.
Only a verified user with the matching authenticated account can accept.

**Current scope:** InviteFlow returns the private URL to the inviter,
who shares it themselves. Automatic team invitation email delivery is
not yet implemented (it would require a separately templated, durable
delivery queue). InviteFlow never silently creates another person's
account or chooses their password.

## Supervisor view

A supervisor opens their event card and sees **Invited & accepted guests**,
a read-only roster that includes:
- Party label and named invited guests.
- Party RSVP state (Awaiting reply / Accepted / Declined).
- Names of guests (including plus-ones) who accepted attendance.

The roster deliberately omits emails, phone numbers, invitation bearer
links, session eligibility, historical corrections, CSV exports and
organiser configuration. Supervisor checks cannot access other event
management endpoints, even via direct API calls. A supervisor cannot
invite or revoke any team member.

There is no operational check-in button in this sprint; Sprint 13 will
introduce QR scanning/fallback codes using this same roster permission.

## Security / implementation

- Prisma schema: `EventTeamMember`, `EventTeamRole`, `EventTeamStatus`.
  The owner remains `Event.ownerId`, not a member row.
- Migration: `20261114000700_event_team_roles` — additive, preserves
  existing events, invitations, guests and RSVP data.
- Backend: `apps/api/src/modules/team/`.
- Central `EventAccessGuard` runs **after** `SessionGuard` on every
  organiser event-scoped controller. It resolves the effective event
  owner ID for the existing owner-filtered query layer without modifying
  the authenticated user identity.
- `TeamAccessService.require(actorId,eventId,'MANAGE'|'ROSTER')` checks
  accepted, ACTIVE membership. Denial is HTTP 404, so other tenants' event
  IDs are not leaked.
- A supervisor's minimal roster is a **separate projection**, not the
  full guest list with some UI buttons hidden.
- Member invitations and revocations validate the *actor* inside a
  serializable database transaction. Owner is the only role permitted to
  grant a co-organiser role.
- All existing event endpoints for invitations, RSVP corrections,
  design publishing, email delivery and template editing are protected
  by the central permission guard.
- Pending, revoked and expired member invitations give zero event access.
  Old links cannot be replayed after acceptance or revocation.
- Only owner/co-organiser can list member email addresses; supervisors
  receive no member list or other contact records.

## API endpoints

All require a signed-in organiser account, except no public team endpoints
exist.

| Method | Endpoint | Roles |
| --- | --- | --- |
| GET | `/api/v1/events/:eventId/team/my-role` | Owner, accepted Co, accepted Supervisor |
| GET | `/api/v1/events/:eventId/team/members` | Owner, Co |
| POST | `/api/v1/events/:eventId/team/invitations` | Owner creates Co or Supervisor; Co creates Supervisor |
| DELETE | `/api/v1/events/:eventId/team/members/:memberId` | Owner all members; Co only Supervisor |
| GET | `/api/v1/events/:eventId/team/roster` | Owner, Co, Supervisor |
| POST | `/api/v1/team/invitations/accept` | Intended signed-in, email-verified account |

## Local test

1. Pull `feature/sprint-12-team-roles`, `npm ci`, `npm run db:generate`,
   `npm run db:migrate` and `npm run dev`.
2. Use **three separate verified InviteFlow accounts** (or three browser
   profiles): organiser, future co-organiser and supervisor.
3. Owner creates invitation for co-organiser and copies the URL; co account
   opens the URL and clicks Accept. Confirm the event appears in the co
   dashboard and that the co can manage guests and invitation templates.
4. Co invites a supervisor. Confirm there is no Co-organiser role option.
   Supervisor accepts, sees only the read-only invited/accepted roster.
5. Supervisor attempts direct GET/POST to event management, guest parties,
   RSVP exports and delivery APIs. Confirm denied.
6. Owner revokes co-organiser. Confirm the co can no longer see or modify
   the event, even with their still-valid login session.
7. Try cross-event URLs, expired and reused links, and using an invite
   link while signed into a different account. All must be denied.
8. Owner can reissue an invitation for a revoked member. Previously used
   invite links remain invalid.

## Remaining launch work

- Manual multi-account/browser QA and full CI sign-off before merge.
- Dedicated durable, configurable team invitation **email** delivery
  if organisers should send rather than copy links.
- Future QR scanner/special code check-in, per-session check-in records and
  audit trails in Sprint 13.
- Additional privileged-action audit attribution to the co-organiser actor
  (historical event revision code currently records effective owner context).
- Multi-instance rate limits, revocation response audit, accessibility,
  abuse analysis and production security/privacy review.
