# InviteFlow — production-like integration testing on Render Free

This is a **full-featured staging environment**, not a simulated or cut-down
InviteFlow. It runs the normal production build (`NODE_ENV=production`),
real Resend and Twilio integrations, signed provider webhooks, database-backed
email/SMS queues, and the same RSVP and gate-check-in code as production.

**Hosting costs:** Render's three resources in this Blueprint use Free plans.
Resend/Twilio usage and any required provider phone numbers or verification
services are billed or trial-limited separately. Review those providers' terms
and costs before sending. **Do not use real guest records** for testing.

## Architecture and limitations

- `inviteflow-web-ebunwadi`: public free Next.js service.
- `inviteflow-api-ebunwadi`: public free NestJS service.
- `inviteflow-db-ebunwadi`: free Render PostgreSQL 16 (1 GB, expires at day 30).
- All in Frankfurt, with the database using private networking.
- The two free web services **cannot accept private-network traffic**;
  Next.js rewrites `/api/v1/*` to the API's public HTTPS address. The
  browser continues to use the same web origin for sessions and requests.
- The API's runtime and one-shot startup migration receive a private
  `DATABASE_URL` with `sslmode=require` from the existing wrapper.
- The public API URL is linked to the frontend through Render's
  `fromService.envVarKey: RENDER_EXTERNAL_URL` and used at frontend build time.
- **First deployment ordering:** the API must become healthy before Render
  creates the web service. The API's `FRONTEND_URL` and `PUBLIC_WEB_URL`
  therefore start as deliberately unusable
  `https://pending-inviteflow-host.invalid` placeholders. Once Render
  assigns the frontend its actual HTTPS URL, set **both** API environment
  variables to that exact URL, redeploy the API, and update these values in
  `render.yaml` before any later Blueprint sync. Do not send test
  invitation/account/phone links before this correction.

**These are real production differences:**

1. Free web services spin down after 15 minutes without inbound traffic.
   The first web request and/or API request can take around a minute each
   to wake them.
2. All scheduled workers run in the API process. When it sleeps, scheduled
   reminder campaigns and 48-hour QR emails/SMS **cannot fire on time**.
   Queued work might resume when the API wakes, but this is not a timing
   guarantee. For functional testing, wake the API and keep it active while
   exercising the real scheduling workflow; do not treat that as proof of
   production scheduling reliability.
3. The free Postgres database expires after 30 days, with a limited
   recovery grace period, and **no automatic backups**. Export any test
   data you want to preserve before expiry.
4. The free workspace shares 750 running-instance hours across all free
   web services, including unrelated existing projects.
5. Free services restrict outbound SMTP ports 25, 465 and 587. We use
   **Resend's HTTPS API**, not Gmail SMTP, so this does not block our
   email-provider integration.
6. Free web services may restart and have an ephemeral filesystem. Real
   event-day QR admission and dependable production email schedules still
   require always-on hosting and a backed-up database.

## Required provider configuration *before the first deployment*

The Blueprint sets `EMAIL_DELIVERY_MODE=resend`,
`EMAIL_WORKER_ENABLED=true`, `PHONE_MESSAGING_MODE=twilio`, and
`PHONE_WORKER_ENABLED=true`. These are not previews. For safety the API
**will refuse to start** if required credentials are missing. Do not disable
startup validation or insert fake provider values to make a deploy succeed.

Register provider accounts and configure:

| API env key | Where to obtain it |
| --- | --- |
| `RESEND_API_KEY` | Resend API key with sending rights |
| `EMAIL_FROM` | Verified sender/domain, for example `InviteFlow <test@your-verified-domain.example>` |
| `RESEND_WEBHOOK_SECRET` | Signing secret from the Resend endpoint configuration |
| `TWILIO_ACCOUNT_SID` | Twilio Account Console SID, starts with `AC` |
| `TWILIO_AUTH_TOKEN` | Twilio account authentication token |
| `TWILIO_VERIFY_SERVICE_SID` | Twilio Verify service SID, starts with `VA` |
| `TWILIO_SMS_FROM` | SMS-capable Twilio sender authorised for your test country/recipient |

The above keys use `sync: false` in `render.yaml` so Render requests them
privately on **initial Blueprint approval**. Enter them in the **Render
Dashboard**, not GitHub, the README, screenshots or chat. `sync: false`
is only applied during *initial* creation; later edits belong on the API
service's Environment page.

Render generates two independent account/invitation signing secrets.
Do not rotate them casually; doing so invalidates existing test tokens.

### Enable WhatsApp business-initiated pass messages

The API also supports real WhatsApp delivery, but this requires:

- `TWILIO_WHATSAPP_FROM`: the approved sender phone in E.164 format.
- `TWILIO_WHATSAPP_PASS_CONTENT_SID`: the approved `HX...` template
  whose variables are (1) event, (2) session, (3) backup code,
  (4) invitation URL.

Add both in the **API Environment page** after Twilio approves the
business-initiated template/sender. Do not put credentials in the repo.
A Twilio trial or WhatsApp Sandbox may not support the same template/
sender workflow, so sandbox success is not equivalent to a real business
sender approval. Our current code intentionally refuses arbitrary
organiser-supplied WhatsApp templates.

## Configure provider callbacks

Resend: register this signed endpoint for delivery/bounce/failure events:

```text
https://<YOUR_FRONTEND_HOST>/api/v1/webhooks/resend
```

Twilio outbound message status callbacks are attached automatically by
the application. Configure the SMS sender or Messaging Service inbound
webhook for STOP/START processing:

```text
https://<YOUR_FRONTEND_HOST>/api/v1/webhooks/twilio/inbound
```

Both use HTTPS. Verify signatures using the real provider-generated
callbacks; do not disable the signature checks. The backend must receive
the correct raw Resend JSON body and Twilio URL-encoded form. Inbound
webhooks go through Next.js's API rewrite to the public API service.

## Practical full end-to-end test sequence

1. **Sign-up and security emails:** register a disposable organiser
   using an inbox you own; confirm a real Resend email arrives; verify
   the email and test expiry/replay and password recovery.
2. **Invitations:** create and publish a test event and a family party,
   send the live invitation email, open it in another browser and RSVP.
   Inspect provider ACCEPTED versus signed DELIVERED/bounce events.
3. **Consent and campaigns:** use a second owned mailbox to opt into
   updates, verify subscription, receive the welcome email, schedule
   and receive reminders/updates, and test unsubscribe and cancellation.
4. **SMS OTP:** with a Twilio-allowed test number, opt in using the
   guest invitation; receive the real SMS verification code; submit it,
   then test wrong/expired code, opt-out and retry limits.
5. **SMS QR pass:** create an accepted attendance session in the next
   48 hours, keep the API awake, and verify the real SMS including link
   and fallback code. Inspect signed delivery callbacks and STOP/START
   suppression. Use only owned/consented numbers.
6. **WhatsApp:** once an approved sender and Content SID exist, repeat
   the pass journey, ensuring delivery receipts and opt-out behaviour.
7. **Gate operations:** test QR/special code scanning, duplicate
   prevention, supervisor permissions, offline provisional scanning,
   reconnection and reconciliation from two devices.
8. **Restart and failure cases:** deliberately wake sleeping web/API
   services, verify sessions survive, replay test events safely, and
   confirm the app handles provider 429/timeouts without duplicate
   sends. Use test-only credentials and disposable data.

The `EMAIL_SAFE_RETRY_ENABLED` flag starts `false` because a
provider-accepted email may have an ambiguous response. After
checking real Resend idempotency keys and receipt webhooks, enable it
temporarily in staging to test the bounded REVIEW recovery path.

## Applying the Blueprint

1. Check the current GitHub PR and Render Blueprint plan.
2. Ensure the Render plan lists **two Free web services and one Free
   PostgreSQL database** and that provider secrets are *manual*.
3. Review the provider's SMS and Verify costs/trial restrictions and set
   test-recipient restrictions where supported.
4. Enter required environment values into **Render**, approve the plan,
   and inspect deployment logs (never share credential values).
5. Once the web service exists, copy its actual HTTPS URL into both
   `FRONTEND_URL` and `PUBLIC_WEB_URL` on the API Environment page and
   redeploy the API. Update `render.yaml` to match before the next sync.
   The bootstrap `.invalid` URL deliberately cannot be used for guests.
6. Test the public frontend's `/api/v1/health/live` and `health/ready`
   routes after the API redeploys.
7. Continue with the test sequence and record results in
   `docs/COMPLETE-E2E-MANUAL-TEST-PLAN.md`.
8. Before free PostgreSQL expires, explicitly decide whether to
   discard the staging data or migrate to a backed-up database.

Review usage and quota alerts frequently. Twilio trial accounts often
restrict SMS/Verify to verified recipients; upgrade and sender approvals
may be needed to fully test UK/international traffic and real WhatsApp
templates.

## Going live later

The code and provider integrations are intended to remain the same.
Upgrade to **always-on compute** and a backed-up PostgreSQL database,
move the API behind private networking when appropriate, verify rate
limits/monitoring, and complete security, privacy, accessibility and
recovery acceptance. Do not treat sleeping free services as evidence
of reliable delivery at the actual event.

This PR only changes deployment configuration and documentation.
It does not create provider accounts, acquire phone numbers, approve
the Blueprint or deploy services.
