# ADR-012 — Explicit Event Membership With Server-Side RBAC

**Status:** Proposed for Sprint 12 draft PR.

## Problem

InviteFlow has owner-scoped Prisma services and no separate event access
roles. Co-organisers need full event administration, except the ability
to appoint another co-organiser. Supervisors need read-only invited/accepted
names and future check-in access. Trusting frontend visibility alone would
expose sensitive guest contact data and permit privilege escalation.

## Decision

Keep the original `Event.ownerId` as the sole organiser owner. Add
`EventTeamMember` for separately authenticated, verified accounts with
per-event CO_ORGANISER or SUPERVISOR roles and PENDING/ACTIVE/REVOKED state.

An owner or co-organiser creates an invitation for a **registered, verified**
account. Only owners can grant CO_ORGANISER. A signed, seven-day invitation
is returned once to the inviter; the recipient must sign in and explicitly
accept it. No role is effective before acceptance. Owner/co can revoke
allowed members at any time; revoked rights disappear immediately.

Use `EventAccessGuard` after the existing session guard across all
event-scoped API controllers. For management routes, only OWNER or
CO_ORGANISER are allowed. The guard resolves the true owner ID, reusing
existing owner-filtered Prisma services. The request's original user ID
remains unchanged. A supervisor can only call a narrowly projected
`/team/roster` endpoint: party labels, invited names, accepted names and
RSVP status. It deliberately omits private email/phone/token fields.

The UI is a convenience, **not** the source of authorization. Supervisor
attempts to access the URL for edit/export routes fail at the API level.

## Trade-offs

- The recipient must have their own verified InviteFlow account first.
  This avoids temporary shared passwords and accidental account ownership.
- Invite links are copied manually. Automatic team-invitation delivery
  requires a new durable email queue and its own editable template, left
  as a follow-up rather than sending unsecured ad-hoc SMTP messages.
- Role grants are scoped per event. The existing organiser API data model
  remains owner-first and must be supplied the effective owner ID by the
  guard; raw services are never exposed directly to guests.
- The owner remains the authoritative legal/controller identity.
  Audit records should also store the *actual acting* co-organiser
  where relevant in a later hardening pass.
- QR scanner and fallback code functionality is deliberately deferred
  until Sprint 13, but the supervisor's read capability is now established.

## Security invariants

1. User ID comes from the authenticated session, never from request JSON.
2. A valid event ID alone is never proof of permission.
3. PENDING or REVOKED members get no access; only ACTIVE after explicit
   signed-token, user-bound acceptance.
4. Co-organisers cannot grant/revoke co-organisers; supervisors cannot
   grant/revoke anyone.
5. Token nonce + HMAC domain separation use the existing
   `ACCOUNT_ACTION_SECRET`, and only SHA-256 token hash and nonce are
   persisted; token never appears in a server GET parameter.
6. Cross-event access is always a 404. Full guest contact records and
   exports are never exposed to supervisors.
7. Revocations apply on the next permission-guard check, not only when
   the user next logs in.

A highly interactive scanner that clicks a specific Accept button or
a stolen recipient session could still act as the recipient; link
previews alone do not activate membership.
