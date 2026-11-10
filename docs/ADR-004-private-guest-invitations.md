# ADR-004 — Guest parties, CSV import and private bearer links

**Status:** Accepted for Sprint 4.

## Domain and data flow

- Each `Event` owns many `GuestParty` records; a party comprises named `Guest` records and an `allowedSeats` allowance. Seats include potential unnamed plus-ones.
- `SessionEligibility` links each party to only the `EventSession` records to which it is invited. Default for a new/imported party is all current sessions; organisers can narrow eligibility.
- An `Invitation` links one party to one **immutable `DesignPublication` version**. The token proves access to that party's invitation only; no organiser account is required.
- Issuing a link is an organiser-only deliberate action. Reissuing after a newer publication changes the token and pins to the new version. Older tokens cease working, while historical published snapshots remain immutable.
- Changing guest names, seat allowances or session eligibility revokes the old bearer link; contact-only edits do not.

## Link security

- The URL is `/invite/{randomUuid}.{hmacSha256(randomUuid:nonce, serverSecret)}`.
- Invitation ID is random, the nonce is random, and the HMAC key is supplied by `INVITATION_LINK_SECRET` (at least 32 bytes). The database stores ID, nonce and SHA-256 `tokenHash`, not plaintext tokens.
- Organisers can retrieve the same active link later: the server recreates it from ID+nonce+HMAC key. The secret must remain stable; changing it invalidates all existing bearer URLs.
- Public resolution uses `POST /api/v1/public/invitations/resolve` with the token in the **body**, not the API path or query string. The human-facing URL necessarily contains the secret, so the frontend serves `noindex`, `no-referrer` and `no-store` protections.
- The public resolver checks a constant-time token comparison, stored SHA-256 hash, revocation, event PUBLISHED status and selected sessions. Invalid/unknown/revoked tokens return the same 404 error.
- The public projection excludes contact email/phone, owner identity, internal event IDs and database metadata. The organiser dashboard (authenticated) alone displays private contact details.
- Private links are bearer credentials. Anyone who receives one can view its invited party. Do not share them publicly or put them in analytics/log statements. Redact request bodies in observability.
- Email and WhatsApp **automated** delivery are not implemented. The WhatsApp URL is opened by a direct organiser click with their chosen message and link.

## Intentional limits and next steps

- RSVP submission, accepted seat counts, and capacity enforcement belong to Sprint 5.
- Guest list import is atomic but **not idempotent**: repeating the same import duplicates the parties. UI guidance should prevent accidental retries.
- CSV supports a standard quoted format, up to 64 KiB / 200 rows / 100 parties. Required header: `party,guest,seats,phone,email`. Repeating a party label groups named guests.
- Session eligibility is currently resolved against the stored publication snapshot and the party's current eligibility. Sprint 5 should address how to preserve/communicate eligibility changes after invitations are shared.
- Bearer URLs remain in browser history; the Next.js and API responses reduce but cannot eliminate that inherent exposure. Production operations must avoid logging secret URLs.

## Cascade deletion policy

Deleting an event (currently allowed only while DRAFT) must not become impossible because of a dangling invitation→publication reference. The foreign key from `Invitation.publicationId` therefore cascades when its parent publication is deleted. Direct deletion of a published event/publication is **not exposed** through public or organiser APIs; historical versions remain intact during ordinary edits, archival and restoration.
