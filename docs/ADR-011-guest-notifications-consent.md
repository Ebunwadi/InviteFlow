# ADR-011 — Verified, Revocable Guest Notification Consent

**Status:** Implemented on the Sprint 11 draft branch; manual Gmail QA pending.

A bearer invitation link allows a guest party to RSVP, but does not prove control of a typed email address. Therefore users must explicitly request email reminders and/or event updates, and ownership of the address must be proven via a time-limited confirmation link before optional notifications can be sent.

An independent GuestNotificationPreference is scoped to the guest party. Changes of address or selected categories require reconfirmation. No organiser-provided contact email automatically becomes a subscription. Unsubscribe works from a dedicated signed email link without an organiser account, plus from the still-valid invitation page. Unsubscribe does **not** delete or change the RSVP.

Confirmation and unsubscribe tokens use distinct purposes under a domain-separated HMAC derived from ACCOUNT_ACTION_SECRET. Only hashes are stored; nonce rotation invalidates old links. The confirmation link expires after 48 hours; unsubscribe links work while the corresponding preference version remains active, including after invitation revocation.

CONFIRM and WELCOME messages are separate durable database jobs. Worker checks invitation/event status, RSVP attendance, preference version, status and recipient before sending; stale jobs cancel. Ambiguous provider results require manual review. Future reminder/update workflows must perform the same check at *send* time.

A single contact preference per guest party is an intentional limitation. Per-attendee subscriptions, unsolicited campaign prevention, provider suppression webhooks and full GDPR consent/retention policies require additional development and review. Sprint 11 does not deliver scheduled reminders or updates, only consent verification and acknowledgement.

## Configurable operational emails and one-click guest confirmation

The template system now covers all current flows: per-event invitation,
reminder, update, guest email confirmation, and guest welcome; plus per-account
organiser email verification and password recovery. Each uses versioned,
structured copy and frozen queue snapshots. The CTA URL, mandatory security
disclosures and guest unsubscribe remain system-owned, so editable content
does not compromise required actions.

For confirmation and verification, the first click in the email opens a
client-rendered page that immediately submits the bearer credential in a
POST body. A server-side GET cannot mutate consent, and fragments are not
sent to the HTTP server or common logs. This does not wholly prevent
JS-enabled link scanners from consuming links; the UX-security trade-off
should be reviewed before public deployment.

Unsubscribe remains a deliberate page action rather than automatically
submitting when the link opens, to avoid accidental removal by link scanners.
