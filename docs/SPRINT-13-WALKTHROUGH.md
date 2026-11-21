# Sprint 13 — QR and fallback-code guest check-in

Status: Draft PR #13. Sprint 12 is merged into main.

## Guest experience

A party that accepts an invitation sees **Your check-in passes** inside
its private invitation page. The party receives **one pass per accepted
session**, with the specific names accepted for that session.

Before the session's **48-hour release point**, the portal displays only
the future availability date. Once released, it shows a real, locally
rendered QR image and a backup special code (G + 12 characters). Private
QR credentials are never sent to an external QR-generation service.

The QR and fallback code are computed from a server-only signing key,
random 128-bit pass ID and per-pass nonce. The database stores SHA-256
credential hashes and nonce, never the raw token or code. A pass is
bound to the current private guest invitation and session. Revoking
or replacing an invitation invalidates its former passes.

The guest does not need an account to view their released pass.

## Staff gate experience

1. The organiser, co-organiser or supervisor signs into InviteFlow.
2. Open **Gate check-in** from the event or supervisor guest roster.
3. Choose the correct session, see accepted and admitted counts.
4. Scan the QR with the camera where the browser supports built-in
   BarcodeDetector, or enter/paste the backup code. Camera processing
   stays entirely on the device. Manual code entry works on browsers
   without camera scanning.
5. A successful lookup shows only the party label and accepted attendee
   names/plus-ones for the selected session. No emails, phone numbers,
   private guest URLs or organiser configuration is returned.
6. Press **Check in** ONLY for each person physically present. If two
   people were invited but one arrived, only one is marked present.
7. Repeated scans return **Already checked in**, never a second entry.
8. Organisers and co-organisers may Undo with a mandatory recorded
   reason. Supervisors cannot Undo.

Entry is permitted from **12 hours before the session starts** to
**24 hours after its end** (or start if no end time is supplied).

Each check-in is protected by an authenticated EventAccessGuard,
a live RSVP and current-invitation check, and a database UNIQUE
constraint on attendee/session. Admissions and reversals are audited
with the actual acting account ID and timestamp.

## Local test

1. Pull `feature/sprint-13-qr-check-in` and run `npm ci`,
   `npm run db:generate`, `npm run db:migrate`, then `npm run dev`.
2. Create a disposable published event with a ceremony session **two
   or three hours from now**. Create a party with one named guest and
   one plus-one allowance, and issue the invitation.
3. Visit the guest's private invitation, RSVP **ATTENDING** with both
   people, and check that the QR and special code appear. With a
   session more than 48 hours away, the code should remain hidden.
4. Sign in as an organiser or accepted supervisor, choose the ceremony
   under **Gate check-in**, and enter the backup code. Confirm the
   exact accepted names appear, with no contacts.
5. Admit only one person. Repeat the scan and verify their status is
   already checked in, while the second person is still absent.
6. Test wrong session, tampered code, revoked invitation and
   unauthorised user. All should be denied by the API.
7. Have a supervisor attempt Undo (denied). Organiser Undo requires
   a reason and adds a reversal audit. Check-in can then be recorded
   again with a new audit action.
8. Run `npm run typecheck`, `npm run lint`, `npm test`,
   `npm run test:integration -w @inviteflow/api` and `npm run build`.

## Technical choices and limitations

- QR is a **48-byte C1 token** encoded as ISO Version 3-L, with
  Reed–Solomon error correction, mask 0 and a four-module quiet zone.
  Matrix output was compared bit-for-bit to a Python QR reference;
  the resulting image decoded with OpenCV.
- Gate requires working internet connectivity; no offline cache/sync.
- Browser BarcodeDetector is not universally supported. The backup
  code is the supported fallback. Broader camera compatibility can
  be improved with an on-device decoding dependency later.
- Public guest passes are protected by the invitation bearer, a
  48-hour availability check, rate limiting and no-store headers.
- **Automatic scheduled email/WhatsApp/SMS sending of QR tickets
  48 hours before the event is not implemented in Sprint 13.**
  That delivery workflow is planned for Sprint 14.
- Production rollout needs privacy/retention, permission, camera,
  multiple-scanner race and failure testing, plus a security review.

## API

- POST `/api/v1/public/check-in/passes`: private guest invitation token
- GET `/api/v1/events/:eventId/check-in/sessions`: staff session summary
- POST `/api/v1/events/:eventId/check-in/lookup`: staff credential validation
- POST `/api/v1/events/:eventId/check-in/admit`: attendee-level admission
- POST `/api/v1/events/:eventId/check-in/reverse`: manager-only correction

These endpoints use POST bodies rather than URL query parameters for
the QR credential and special code, avoiding URL/server-log leakage.
