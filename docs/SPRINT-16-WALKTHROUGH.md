# Sprint 16 — Verified SMS and WhatsApp entry-pass links

**Status:** Draft PR. Sprints 1–15 are merged to main.
**Provider:** Twilio Verify for SMS ownership proof; Twilio Programmable
Messaging for SMS and WhatsApp. PHONE_MESSAGING_MODE is disabled by default.

## What is built

An attending guest opens their private invitation and can optionally choose
SMS, WhatsApp or both for check-in pass notifications.

1. The guest enters their **own** number in E.164 format, for example
   +447700900123. Importing a number as an organiser does not give consent.
2. InviteFlow initiates a **real Twilio Verify SMS challenge**. No preview
   PIN, known test bypass or stored plaintext OTP is implemented.
3. The guest submits the code (10-minute InviteFlow expiry, 5 attempts).
   The backend asks the Twilio Verify Check API whether the code is approved.
4. The preference becomes ACTIVE only after approval; channels have separate
   consent switches, stored with a version so changing/withdrawing consent
   invalidates pending jobs.
5. 48 hours before each future accepted session, a durable worker schedules
   one unique message per eligible party, session **and selected channel**.
   It shares the Sprint 13/14 pass with the portal and email worker.
6. An SMS contains the **private invitation/pass URL and backup special
   code**. Standard SMS does not carry an inline QR picture.
7. WhatsApp uses an approved **business-initiated Content Template** with
   variables 1=event title, 2=session name, 3=backup code,
   4=private invitation URL. The guest opens the URL to view their QR.
   The WhatsApp template must be approved with the exact variables before
   enabling WhatsApp for the environment.
8. Organisers/co-organisers see live per-channel queued/accepted/failure
   outcomes in **Event → Gate check-in**. Supervisors cannot see phone numbers.

A missing or invalid provider configuration prevents real sends. No
unverified/organiser-supplied phone number may be used to mail pass secrets.

## Security properties

- The current invitation token, event publishing, RSVP/session eligibility,
  verified phone preference, selected channel and version are checked again
  immediately before every attempt.
- Unique DB key (partyId, sessionId, channel), atomic worker leases and
  no automatic retry of ambiguous provider results help prevent duplicates.
- No raw invitation URL, QR payload or backup special code is stored in the
  message jobs. The server regenerates them only while sending.
- Phone numbers are only shown to managers in delivery history and never
  returned from public subscription/status endpoints.
- Signing failures, lost consent, revoked invitation, declined RSVP and
  expired sessions stop private messages. Accepted means Twilio accepted
  the message, not that the recipient read or received it.
- Only one phone subscription request per five minutes and five daily
  requests per guest party. Five verification attempts maximum.
- The guest can opt out at any time using their current invitation.
- There is **no phone-only signup without first accepting an invitation**.
- Configuring phone delivery requires a public HTTPS URL; localhost links
  are not suitable for messages opened on another handset.

## Provider setup

Set these in apps/api/.env (never in git or a client bundle):

    PHONE_MESSAGING_MODE=twilio
    PHONE_WORKER_ENABLED=true
    TWILIO_ACCOUNT_SID=...
    TWILIO_AUTH_TOKEN=...
    TWILIO_VERIFY_SERVICE_SID=...
    TWILIO_SMS_FROM=+...
    TWILIO_WHATSAPP_FROM=+...
    TWILIO_WHATSAPP_PASS_CONTENT_SID=HX...
    PUBLIC_WEB_URL=https://your-real-staging-domain.example

For an SMS-only rollout, leave WhatsApp unset. WhatsApp selection stays
disabled until its sender and an approved Content SID are configured.
Phone delivery can remain disabled while the rest of InviteFlow works.

**Important:** For an actual production rollout, create a Twilio Messaging
Service where required by sender-country rules, ensure regulatory A2P
registration, configure verified business WhatsApp onboarding and approval,
delivery/bounce/complaint callback processing, STOP/opt-out webhook
synchronisation and regional privacy rules. These operational/compliance
requirements are not completed by this sprint. Do not use personal or real
guest lists during development testing.

## Test plan

1. Apply migrations; run npm ci, npm run db:generate,
   npm run db:migrate, npm run dev.
2. In disabled mode, confirm phone subscription UI says unavailable and
   no Twilio requests or phone jobs are dispatched.
3. Configure your own **test/staging Twilio project**, verified sender,
   public HTTPS staging URL, and a phone you control. Do not use real guests.
4. Publish a test event with one session 2–3 hours in the future. Accept
   the guest invitation.
5. Choose SMS; enter your own E.164 phone; verify using the received SMS
   code. Wrong codes and excessive attempts must be denied.
6. The worker should create one SMS job. Confirm the SMS includes the
   private link and backup code, and the QR is visible in the portal.
7. With a separately configured and approved WhatsApp template, opt into
   WhatsApp, verify number again and check the templated message.
8. Test unsubscribing before dispatch, revoked invitation, declined RSVP,
   wrong session, disabled channel and repeated worker ticks. None may
   send an unauthorised or duplicate private message.
9. Open Gate check-in as organiser, co-organiser, and supervisor. Only
   organisers/co-organisers may view phone delivery recipients.
10. Run npm run typecheck, npm run lint, npm test,
    npm run test:integration -w @inviteflow/api and npm run build.

## Scope limitation

SMS and WhatsApp send **links to the private QR in the guest portal plus
the backup code**; this sprint does not attach a QR bitmap/MMS image or
upload a QR to a public media host. WhatsApp requires a separately approved
outbound template. Provider delivery webhooks, STOP synchronisation and
production load tests remain launch gates.

## Code map

- Prisma: apps/api/prisma/schema.prisma and
  migrations/20261121000500_verified_phone_passes/migration.sql
- Twilio REST adapter: apps/api/src/modules/guest-phone/phone-provider.ts
- Consent: apps/api/src/modules/guest-phone/guest-phone.service.ts
- HTTP endpoints: apps/api/src/modules/guest-phone/guest-phone.controller.ts
- Worker: apps/api/src/modules/guest-phone/phone-pass.worker.ts
- Frontend: apps/web/src/components/guest-phone-preferences.tsx and
  Event → Gate check-in.
