# ADR-013 — Per-party/session QR; individual audited admissions

Status: Proposed.

The RSVP model supports households and plus-ones across several event
sessions. **One QR per guest party per session** keeps the invitation
simple, but the gate must NOT automatically mark a whole party present.

Use a CheckInPass bound to the party, session and current revocable
invitation hash. The QR payload is an opaque pass ID + short
domain-separated HMAC (no contact data). A separately derived
12-character fallback code provides a camera-free credential.
Persist only hashes, nonce and invitation binding, not the raw secrets.

Opening a guest invitation after RSVP acceptance returns passes only
from 48 hours before each session. Gate lookups validate not just the
credential but live event status, current invitation, session eligibility
and actual RSVP attendance. Gate POST rechecks the credential again;
knowing an attendee ID alone is never enough to mark arrival.

Only OWNER, CO_ORGANISER and SUPERVISOR may check in accepted attendees.
A DB unique constraint on (attendeeId, sessionId) resolves repeated
scans and races. Store authenticated actor IDs and append separate
CHECKED_IN / REVERSED audit actions. Only OWNER / CO_ORGANISER may reverse
an admission, with a required reason. Supervisor rosters never expose
private contacts or organiser capabilities.

The 48h release is distinct from the gate's operational window
(12h before through 24h after). Automated 48h email/SMS/WhatsApp
delivery is deferred to Sprint 14. Browser camera capability varies,
so a manual fallback code is mandatory. No offline gate operation
is supported in this sprint.
