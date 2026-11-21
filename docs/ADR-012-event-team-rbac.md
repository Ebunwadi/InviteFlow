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

An organiser or co-organiser can invite any email address. InviteFlow
provisions a non-loginable pending account if the email is unknown and
queues a signed, seven-day invitation using a versioned, editable email
template. New recipients choose their own name and Argon2id password on
the invitation page; email verification and membership activation are
atomic. Existing recipients sign in and explicitly accept. Only owners
can grant CO_ORGANISER. No role is effective before acceptance.
Revocations immediately withdraw event access.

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

- A provisioned account has no usable credentials or API access until
  the emailed invite is accepted. Its password can only be set by the
  recipient who proves control of the invited mailbox.
- Emails use a dedicated durable queue with frozen TEAM_INVITATION
  template, stale-job suppression, and no raw token in the database;
  real provider mode does not expose the raw link to the inviter.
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


## Account provisioning safety

`User.inviteSetupPending` is false for every existing user and true only
for auto-provisioned invitees. Login, background session reuse and standard
password reset/verification resends cannot activate the pending account.
The signed, time-limited invitation authorises creating *only that*
provisioned account's password and name; it never changes credentials of
an existing registered user. Password hashing and membership activation
occur in a serializable transaction, after another explicit button/form
submission. Merely fetching or executing JavaScript on the emailed URL
cannot activate it. The security scanner threat is thus avoided for
ordinary automated link opening.
