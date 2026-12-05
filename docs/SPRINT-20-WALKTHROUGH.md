# Sprint 20 — Encrypted offline QR scanning, freeform invitation studio and safe uncertain-email recovery

Sprint 20 implements the three previously deferred advanced capabilities,
without weakening the admission, content-security, or email-delivery contracts.

## 1. Offline digital gate (provisional until server reconciliation)

### Core design
- Gate supervisor, organiser or co-organiser opens
  /dashboard/events/:eventId/check-in/offline while authenticated.
- Within 48 hours of the session, POST-free authenticated GET
  /api/v1/events/:eventId/check-in/offline-manifest/:sessionId supplies
  a short-lived, event/session-scoped, contact-free snapshot of confirmed
  guests and SHA-256 QR/backup-code hashes. No raw QR code, invitation
  token, contact address or phone number is returned.
- The manifest is valid for a maximum of 12 hours and cannot authorise
  local scans before the server's entry-opening window (12h before session).
- The browser requires a separate 12+ character passphrase to derive a
  256-bit AES-GCM encryption key via PBKDF2-SHA256 (250,000 iterations).
  It encrypts the roster AND any scanned raw credential/queue in IndexedDB.
  The passphrase is never persisted. A lost passphrase means the local queue
  cannot be recovered. Keep the device secure; no client can guarantee
  complete protection from a compromised or already-unlocked browser.
- The opt-in service worker caches only the offline gate route and static
  Next.js assets. It does not cache API responses, other private pages,
  authentication state, invitations or credentials.
- A QR scanner uses the browser's BarcodeDetector on supported devices;
  manual QR text or special-code entry remains available. The local
  matcher computes SHA-256 of the credential and compares to the
  prepared hashed passes, showing only this session's eligible attendees.
- Each attendant explicitly records one provisional offline admission
  per attendee. No network request is attempted while disconnected.
- Once online and authenticated, "Synchronise pending scans" calls the
  **existing** server-authoritative /check-in/admit API for EACH queued
  attendee/credential. Server rules still check membership, event
  publication, valid unrevoked invitation, live RSVP, session, pass,
  entry window and unique admission.
- A successful result clears the raw local credential. An already-admitted
  result is flagged for duplicate review, and rejected results remain
  visible for organiser investigation. Save encrypted progress after each
  response so reconnect interruptions can be resumed.
- An expired manifest cannot take new local scans, but its encrypted
  pending queue can still be opened and synchronised.

### Important offline limitations
**Disconnection cannot give an offline client knowledge of a revocation
or an admission made on another disconnected device.** Local matches
are *provisional* and never equal final admission. Two devices may
record the same attendee offline; server reconciliation flags the
later duplicate. A past entry window may also cause a delayed sync
to be rejected, requiring an audited human resolution. This is not
a globally consistent, cryptographically authoritative offline
admission system.

The client must first be visited and prepared online over HTTPS.
Service-worker and BarcodeDetector support vary by browser;
test on each actual gate device and use the backup code if camera
decoding is unavailable. Use a separate passphrase per device.
Secure and clear cached rosters after the event. Avoid printing or
sharing the encrypted device passphrase.

### Relevant code
- apps/api/src/modules/check-in/offline-gate.service.ts
- apps/api/src/modules/check-in/check-in.controller.ts
- apps/web/src/lib/offline-gate.ts
- apps/web/src/app/dashboard/events/[eventId]/check-in/offline/page.tsx
- apps/web/public/offline-gate-sw.js

## 2. Flexible drag-and-drop invitation canvas

Organisers can choose "Start drag-and-drop design" in the existing studio.
A freeform canvas replaces the fixed template body while retaining the
template's background/colour palette. On the canvas they can:
- Add/reorder up to 32 text, heading, date, venue, ornament and image blocks.
- Drag blocks freely across a 4:5 invitation, resize from the corner,
  rotate, change typeface, colour, font size, alignment, and edit text.
- Move selected blocks by keyboard arrows (Shift for larger increments),
  move layer order forward/backward, and delete elements from a visible
  toolbar or Delete/Backspace on the focused canvas block.
- Undo and redo up to 30 design changes, including entire drag gestures,
  with buttons or Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z.
- Upload source PNG/JPEG/WebP photos up to 10 MB; browser auto-resizes and
  compresses them to at most 350 KB per image, up to six per invitation.
  The saved JSON layout is bounded to 3 MB; backend checks signatures
  and size independently. The upload strips source photo metadata.
- Save the exact canvas layout in PostgreSQL and publish immutable
  snapshots so older guest links remain pinned to older designs.
- Return to classic invitation layout deliberately.
- Preview current draft and historical versions without changing them.

Only structured fields are saved and React renders escaped text;
NO arbitrary HTML, JavaScript, executable CSS, remote image URLs,
SVG or unlimited upload sizes are accepted. This is a free-position
editor, not a general HTML website builder or a Canva-grade image
processing application.

### Relevant code
- apps/api/src/modules/design/dto/save-design.dto.ts
- apps/api/src/modules/design/designs.service.ts
- apps/api/prisma/migrations/20261205000200_offline_designer_safe_retries/
- apps/web/src/components/freeform-canvas.tsx
- apps/web/src/components/freeform-design-editor.tsx
- apps/web/src/components/invitation-preview.tsx

## 3. Automatic safe retry of uncertain email sends

Resend's official idempotency-key documentation states that matching
requests with the same key are deduplicated for **24 hours**:
https://resend.com/changelog/idempotency-keys

Every existing email worker already uses one persistent job ID as its
Resend idempotency key. Sprint 20 records firstAttemptAt on five
email queues: invitations, account actions, guest notification
confirmations/welcome, campaigns, and 48-hour QR-pass email jobs.

When BOTH EMAIL_DELIVERY_MODE=resend and
EMAIL_SAFE_RETRY_ENABLED=true are set:
- Only REVIEW cases caused by a provider-unknown response, a limited
  list of 5xx responses, or a crashed worker can auto-return to QUEUED.
- Only when firstAttemptAt exists and is less than 20 hours old, there
  are fewer than three prior attempts, and retry backoff has elapsed.
- Exactly the SAME job ID/idempotency key is used; provider-side
  deduplication prevents a second identical request within the window.
- Consent, recipient, token validity and event status are revalidated
  by each worker before dispatch.
- A changed payload can elicit a Resend 409 and stays REVIEW,
  without resetting the key or sending new credentials.

EMAIL_SAFE_RETRY_ENABLED=false is the default. Gmail/SMTP,
unsupported providers, legacy jobs without firstAttemptAt,
expired idempotency windows, provider 409/422 conflicts and uncertain
SMS/WhatsApp sends **remain in manual review**, not automatically resent.
No downstream delivery guarantee can be inferred from an ACCEPTED
provider response.

### Relevant code
- apps/api/src/modules/delivery/safe-resend-recovery.ts
- apps/api/src/modules/delivery/email-worker.service.ts
- apps/api/src/modules/account-email/account-email.worker.ts
- apps/api/src/modules/guest-notifications/guest-notifications.worker.ts
- apps/api/src/modules/campaigns/guest-campaigns.worker.ts
- apps/api/src/modules/check-in/check-in-delivery.worker.ts
- apps/api/.env.example

## Running Sprint 20 locally

    git switch feature/sprint-20-offline-studio-safe-retry
    npm ci
    npm run db:up
    npm run db:generate
    npm run db:migrate
    npm run typecheck
    npm run lint
    npm test
    npm run test:integration -w @inviteflow/api
    npm run build
    npm run dev

Use real HTTPS for service-worker/camera staging on gate phones.
localhost may work for development, but a local computer's localhost
is not reachable as localhost from a different phone.

The detailed manual end-to-end plan for ALL 20 sprints is in
docs/COMPLETE-E2E-MANUAL-TEST-PLAN.md. Do not deploy publicly until the
full test plan passes and privacy/security and backup gates are resolved.
