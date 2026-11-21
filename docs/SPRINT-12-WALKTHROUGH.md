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

## Email-first invitation and account creation

1. On **Event → Event team**, enter the person's email address, even if
   they have NEVER registered with InviteFlow, and choose Co-organiser
   or Supervisor. A co-organiser can only invite Supervisors.
2. Press **Send invitation email**. Inside a serializable transaction,
   InviteFlow finds or creates a user for that email, creates a PENDING
   membership, and queues an email using the current configurable
   **TEAM_INVITATION** event email template.
3. A provisioned account has `inviteSetupPending=true`, a random unusable
   password sentinel and an unverified email. It cannot sign in, reset its
   password through Forgot Password, or see any event until setup.
4. The email worker uses the same Gmail/Resend provider and durable queue
   as InviteFlow's other emails. Its email includes a signed seven-day link.
   The job contains only the recipient, hashed token and frozen template;
   the raw URL is reconstructed at send time. ACCEPTED is not DELIVERED.
5. The recipient clicks the link and sees event name/role.
   **Just opening it does nothing**: token inspection is read-only.
6. **New account:** enter full name, choose a password, and confirm it.
   Press **Create account & accept invitation**. The server validates the
   signed token again, hashes their password using Argon2id, marks the
   email verified (proof of mailbox ownership), and makes the membership
   ACTIVE in one transaction, then sets an HttpOnly login session cookie.
7. **Existing account:** sign in using the email that received the
   invitation, complete normal email verification if needed, and press
   **Accept team invitation**. No password or name is overwritten.
8. Revoking a member removes access immediately; pending/queued emails
   are cancelled when possible. Reissuing creates a fresh signing nonce
   and invalidates previous links.

**No passwords are sent or exposed to the organiser.** The inviter only
enters an email address and role. In real Gmail/Resend mode the bearer
token is emailed privately, never returned by the create endpoint.
For PREVIEW mode, an explicit preview-only test URL is displayed instead.

The invite message is editable in **Event → Email templates →
Team member invitation**. Subject, copy, colours, button text and layout
can all change without code changes. Essential security disclosures and
the trusted acceptance link cannot be removed by editing the template.

Invitation lifetime: seven days. Signed with domain-separated HMAC
derived from `ACCOUNT_ACTION_SECRET`, stored only as SHA-256 hash and
nonce. Email scanners opening the link never create an account, select
credentials or accept a team role: an explicit user-submitted form/button
POST is required.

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

Team/event management requires an authenticated organiser/co-organiser.
Public invitation inspection and account setup are authenticated by the
signed email token (and rate limited) without exposing guest contact data.

| Method | Endpoint | Roles |
| --- | --- | --- |
| GET | `/api/v1/events/:eventId/team/my-role` | Owner, accepted Co, accepted Supervisor |
| GET | `/api/v1/events/:eventId/team/members` | Owner, Co |
| POST | `/api/v1/events/:eventId/team/invitations` | Owner creates Co or Supervisor; Co creates Supervisor |
| DELETE | `/api/v1/events/:eventId/team/members/:memberId` | Owner all members; Co only Supervisor |
| GET | `/api/v1/events/:eventId/team/roster` | Owner, Co, Supervisor |
| POST | `/api/v1/team/invitations/accept` | Intended signed-in, email-verified existing account |
| POST | `/api/v1/public/team-invitations/inspect` | Valid private signed token (read-only) |
| POST | `/api/v1/public/team-invitations/complete-setup` | Valid token for a provisioned user, full name and chosen password |

## Local Gmail test

1. Switch to `feature/sprint-12-team-roles`, run `npm ci`,
   `npm run db:generate`, `npm run db:migrate` and `npm run dev`.
   Preserve your development Gmail configuration with
   `EMAIL_WORKER_ENABLED=true`.
2. As an organiser, open the event's **Email templates** section and
   customise **Team member invitation**. Save, then return to Event team.
3. Enter an email inbox **not yet registered** with InviteFlow and
   click Send invitation email. Expect email status QUEUED initially,
   then PREVIEWED or ACCEPTED depending on delivery mode.
4. Open the received email on the same computer. Clicking the link
   should show a form to enter full name, password and confirmation.
   Before submitting, confirm there is still no ACTIVE membership.
5. Complete the form. Confirm it signs the new user in and opens the
   permitted event view. The organiser never chose that password.
6. Invite an **already registered** account. It should see Sign in,
   not the create-account form. Confirm only the correct account
   can accept.
7. Test expired, revoked, reused and replaced links, and a supervisor
   trying to open management/export endpoints. All must be denied.
8. PREVIEW mode does not deliver mail; the organiser UI displays a
   preview-only link for development.

Migration `20261121000100_team_email_onboarding` adds the restricted user
flag, configurable Team invitation email type and durable jobs. Existing
event, guest, RSVP and account records remain intact.

## Remaining launch work

- Manual multi-account/browser QA and full CI sign-off before merge.
- Provider delivery/bounce webhooks, suppression lists, abuse protection,
  failure-resolution UI and full production security/privacy review.
- Future QR scanner/special code check-in, per-session check-in records and
  audit trails in Sprint 13.
- Additional privileged-action audit attribution to the co-organiser actor
  (historical event revision code currently records effective owner context).
- Multi-instance rate limits, revocation response audit, accessibility,
  abuse analysis and production security/privacy review.
