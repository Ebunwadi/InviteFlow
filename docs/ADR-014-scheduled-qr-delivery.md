# ADR-014 — Consent-bound automatic session QR delivery

**Status:** Proposed — Sprint 14.

## Decision

Automatically schedule a single durable email per guest party per
session when the accepted session enters its final 48 hours.
A guest must have explicitly opted into reminders and independently
verified the mailbox. Never use an unverified email just because
the organiser entered it in the guest list.

Store a frozen, editable CHECK_IN_PASS template snapshot, a hashed
invitation binding, destination, preference version and pass ID.
Never store the raw QR, special code or invitation token in the queue.
Reconstruct all three at send time and validate the live RSVP,
session eligibility, consent version and invitation validity.

Generate a real PNG QR with Node built-ins and send it via inline CID
attachment. Both Gmail (local only) and Resend support this form.
The backup code and accepted attendee names are always present
regardless of organiser template edits.

Use a unique (partyId,sessionId) key to avoid duplicate scheduling
across workers, a lease for queue claims, bounded retry for
definite rate limits, and REVIEW for uncertain provider outcomes.
A scheduled tick scans and paginates events within the next 48h.

## Trade-offs and follow-up

A background worker cannot deliver at exactly 48:00:00 due to
network/restart timing. Catch up until session start, never after it.

SMS/WhatsApp remain unsupported until the guest verifies the phone,
chooses a permitted channel, and a compliant provider/template is set
up. No private bearer code is ever automatically sent to an
organiser-entered, unverified number.
