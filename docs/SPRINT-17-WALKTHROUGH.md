# Sprint 17 — Twilio delivery receipts and STOP/START synchronisation

**Status:** Draft, stacked on Sprint 16 PR #16. Sprints 1–15 merged.
**Scope:** Phone entry-pass messages; email delivery is unchanged.

## New capabilities

- Public, signed provider status endpoint: POST /api/v1/webhooks/twilio/status
- Public, signed incoming messages endpoint: POST /api/v1/webhooks/twilio/inbound
- Every new outbound SMS or WhatsApp request includes its own StatusCallback URL.
- Store deliveryState, deliveryUpdatedAt, and a bounded deliveryErrorCode separately from the initial outbound API acceptance.
- Gate check-in screen shows provider states ACCEPTED, SENT, DELIVERED, READ, FAILED and UNDELIVERED.
- Signed STOP turns off only the affected SMS or WhatsApp channel, across all events for the number, and cancels queued jobs. Permanent global suppression prevents any future phone pass from bypassing the opt-out.
- START clears the provider-level block but never silently re-enables a guest subscription. The guest must opt in and verify their number anew.
- Incoming Twilio message SIDs are persisted atomically with opt-out actions. Duplicate/retried STOP cannot override a later START.
- Twilio blocked-recipient error 21610 also suppresses future sends for that number and channel.
- Already-sent/in-flight messages cannot be recalled; an ACCEPTED API response is not evidence of delivery to the handset.

## Webhook configuration

Use the existing Sprint 16 Twilio credentials, verified sending number, and PUBLIC_WEB_URL pointing to a real publicly routable HTTPS origin. The outbound API includes this per-message callback automatically:

    https://YOUR_PUBLIC_DOMAIN/api/v1/webhooks/twilio/status

For the SMS sender / Messaging Service, configure an incoming-message HTTP POST webhook:

    https://YOUR_PUBLIC_DOMAIN/api/v1/webhooks/twilio/inbound

Enable Twilio Advanced Opt-Out in the Messaging Service to receive OptOutType STOP/START when the provider supports it. A signed incoming message containing an exact standard STOP/START keyword is also recognised. Some sender configurations intercept or drop opt-out messages rather than forwarding them; test the actual Twilio sender. Only the configured sender numbers are recognised. Multiple sender-pool numbers need an explicit expansion of the current implementation.

Twilio callbacks do not use a browser session. The webhook controller requires form-urlencoded content and validates the full signature, including all form fields, using the server-defined public URL and TWILIO_AUTH_TOKEN. Invalid signatures and malformed forms are rejected. The POST body and X-Twilio-Signature header must reach the API unmodified through Next.js. Never disable signature verification in staging.

The inbound endpoint returns empty TwiML; Twilio is responsible for its standard STOP acknowledgment. No private invitation tokens appear in webhook log/response bodies.

## Delivery semantics

- ACCEPTED: Twilio accepted the outbound request. No handset delivery proven.
- SENT: Sent toward the carrier/channel.
- DELIVERED: Twilio reports a delivery receipt, not guaranteed personally seen.
- READ: Read receipt for supported channels.
- FAILED / UNDELIVERED: provider-reported failure; never automatically resend a potentially ambiguous private pass.
- Callback states are monotonic. Unknown, duplicate and out-of-order callback events cannot downgrade the delivery state.
- A callback must match the sent message SID, account, and recipient. Inbound STOP/START must also match the configured sender.
- Legacy jobs sent before these changes may not have a delivery receipt.

## Testing

1. Checkout feature/sprint-17-phone-delivery-webhooks, generate Prisma client, apply migrations and run the app.
2. Run npm run typecheck, npm run lint, npm test, npm run test:integration -w @inviteflow/api and npm run build.
3. Fabricate an unsigned, tampered, malformed or wrong-path webhook; confirm HTTP 403 and no database mutation.
4. Configure real test Twilio phone numbers and an HTTPS staging URL. Use a phone you control. Confirm delivery status changes from ACCEPTED to SENT/DELIVERED or FAILED/UNDELIVERED after callbacks.
5. Test duplicate and delayed statuses, terminal error codes, and wrong-recipient events.
6. Reply STOP and verify SMS suppression across events, queued cancellation and preservation of an independently authorised WhatsApp subscription. Test WhatsApp STOP separately.
7. Reply START and confirm it only removes suppression; the guest must re-verify before re-subscribing. Retry an earlier signed STOP with the same MessageSid; it must be ignored.
8. Test Twilio 21610 on outbound messages and STOP behaviour when a sender does not forward inbound webhooks.
9. Confirm supervisors never receive access to phone numbers or delivery history.

## Outstanding launch gates

Production still requires real SMS and WhatsApp testing, a verified sender, approved WhatsApp template, appropriate consent/privacy notices, monitoring of callback failures, data retention/cleanup, and checks for messaging regulations in intended countries. Unsent messages queued before an opt-out are blocked; in-flight requests cannot always be recalled.

## Code map

- Database: apps/api/prisma/schema.prisma, migration 20261121000600_phone_receipts_optout
- Signature validation: apps/api/src/modules/guest-phone/twilio-webhook-signature.ts
- HTTP: apps/api/src/modules/guest-phone/twilio-webhooks.controller.ts
- Receipt/STOP state: apps/api/src/modules/guest-phone/twilio-webhooks.service.ts
- Sender: apps/api/src/modules/guest-phone/phone-provider.ts
- Queue safety: apps/api/src/modules/guest-phone/phone-pass.worker.ts
- Opt-in guard: apps/api/src/modules/guest-phone/guest-phone.service.ts
- Unit tests: apps/api/src/modules/guest-phone/twilio-webhooks.spec.ts
- Database tests: apps/api/src/modules/guest-phone/guest-phone.integration.spec.ts
- UI: apps/web/src/app/dashboard/events/[eventId]/check-in/page.tsx

Reference: https://www.twilio.com/docs/messaging/guides/track-outbound-message-status
Reference: https://www.twilio.com/docs/usage/webhooks/webhooks-security
Reference: https://www.twilio.com/docs/messaging/tutorials/advanced-opt-out
