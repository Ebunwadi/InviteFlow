# InviteFlow — Full Release Acceptance Test Checklist

Use this after Sprint 20 is merged and before accepting real public
event guests. See `docs/COMPLETE-E2E-MANUAL-TEST-PLAN.md` for
step-by-step manual acceptance cases covering Sprints 1–20. Record **date, environment, test user, expected/actual
result and evidence** for failures. Do not paste private invitation
tokens or credentials into bug reports. Use a disposable event and
test phone numbers/mailboxes you control.

## 0. Prerequisites and safe staging

- [ ] Create a staging deployment with HTTPS, a dedicated PostgreSQL DB
  and non-production event test data.
- [ ] Seed organiser, co-organiser and supervisor accounts with separate
  login sessions.
- [ ] Configure protected DNS/domain, cookie policies, public URL and
  correct timezone.
- [ ] Apply all database migrations, verify readiness/liveness checks.
- [ ] Prepare test mailboxes and, if enabled, a Twilio account, Verify
  service, sender and approved WhatsApp outbound template.
- [ ] Keep real phone delivery disabled until Twilio compliance and
  callback tests are completed.

## 1. Accounts and sessions

- [ ] Register, verify account via email, sign in and sign out.
- [ ] Resend verification and confirm action links cannot be replayed.
- [ ] Forgot/reset password, wrong/expired/replayed token.
- [ ] Confirm browser session refresh and explicit logout invalidates
  protected access.
- [ ] Test account recovery and platform-managed security email templates;
  organisers must not edit verification/reset email designs.

## 2. Events and invitation design

- [ ] Create draft wedding, other event type and custom type.
- [ ] Set correct timezone and session times, venues and capacities.
- [ ] Save draft, edit, publish, archive and restore; verify safety.
- [ ] Design invitation using each available template and colour.
- [ ] Preview current draft and historical version on mobile and desktop.
- [ ] Publish another design version; verify earlier guest links remain
  pinned until explicitly reissued.
- [ ] Test small-screen usability, keyboard focus, contrast and motion
  preferences.

## 3. Guest management

- [ ] Create a single guest and a family with multiple named guests.
- [ ] Add phone/email and session eligibility, edit contact data without
  revoking a valid private link.
- [ ] Import a CSV of guests; verify escaped commas, duplicate rows,
  invalid records and file-size limits.
- [ ] Search, filter by RSVP status, inspect possible duplicate warnings.
- [ ] Select and generate links for a safe batch (up to 25), sharing
  manually via consent-appropriate channels.
- [ ] Revoke/reissue links; verify old tokens become invalid.
- [ ] Decline or change a guest response and inspect audit history.

## 4. RSVP and configurable questions

- [ ] Accept/decline a private invitation using a guest without an account.
- [ ] Only eligible named guests and permitted plus-ones can respond.
- [ ] Assign each accepted guest the permitted ceremony/reception sessions.
- [ ] Test event and session capacity, last-seat concurrency.
- [ ] Test RSVP deadline, revision conflicts and request idempotency.
- [ ] Create required text and choice questions (dietary/accessibility).
- [ ] Required questions block blank acceptance, disabled questions
  no longer appear, invalid options are rejected.
- [ ] Edit RSVP answers; confirm authorised report export and sensitive
  information protections.
- [ ] Confirm organiser corrections retain an audit trail.

## 5. Seating

- [ ] Create a table per session; choose capacities and rename.
- [ ] Assign a guest to different tables in ceremony and reception.
- [ ] Prevent cross-session table assignment and overfilled tables.
- [ ] Prevent deleting occupied tables or reducing below occupied seats.
- [ ] Update RSVP/attendance; stale seating assignments must not persist.
- [ ] Print the plan and export seating CSV; check formula escaping.
- [ ] Confirm supervisor cannot access organiser seating tools.

## 6. Team and roles

- [ ] Invite co-organiser and supervisor, including a brand-new account.
- [ ] Invitee sets display name/password and activates through email link.
- [ ] Organiser and co-organiser manage events; co-organiser cannot grant
  co-organiser powers if the current role rules prohibit it.
- [ ] Supervisor only accesses roster and authorised gate tools, not
  email recipients, custom RSVP answers or operation metrics.
- [ ] Revoke access and verify sessions/APIs deny further actions.
- [ ] Cross-event, cross-organiser and forged event IDs always fail.

## 7. Email notifications

- [ ] Edit, preview and save invitation and follow-up email templates.
- [ ] Queue and send to an opted-in test guest through real provider.
- [ ] Confirm queued, processing, previewed/accepted, failed and review
  statuses are displayed without manual browser refresh where supported.
- [ ] Confirm signed verification links cannot be consumed accidentally
  by link-preview scanners.
- [ ] Test scheduled campaign sends, cancellations and consent removal.
- [ ] Test automatic 48-hour QR-pass email send with eligible recipients.
- [ ] Retry only definitively failed invitation emails; REVIEW remains
  blocked until provider reconciliation.
- [ ] Inspect operations dashboard, counts, errors and CSV export.
- [ ] Do not interpret ACCEPTED as confirmed inbox delivery.

## 8. SMS/WhatsApp (only when compliance-approved)

- [ ] Real Twilio Verify OTP: right/wrong/expired/reused challenge.
- [ ] Consent across channels, unsubscribe, resubscribe.
- [ ] Approved outbound WhatsApp template and SMS sender test.
- [ ] Signed callbacks: forged and tampered payloads return 403.
- [ ] Verify delivered/undelivered/failed status updates and replay
  protection, including out-of-order events.
- [ ] SMS STOP, START and WhatsApp STOP: future opted-out sends blocked
  across events, without implicit re-opt-in.
- [ ] Blocked-recipient 21610 reflected in global suppression.
- [ ] Confirm public webhook routing, reverse proxy, HTTPS and Twilio
  sender configuration work in the intended hosting environment.

## 9. Event-day gate and contingency

- [ ] QR scan and backup code work for accepted guests in release window.
- [ ] Scanning a pass does not automatically admit every party attendee.
- [ ] Duplicate admission is blocked server-side and recorded as such.
- [ ] Wrong session, revoked invitation, missing attendance and
  expired/out-of-window entry all fail.
- [ ] Authorised manager reversal requires a reason and audit trail.
- [ ] Prepare and print an emergency roll call while online; confirm it
  includes no contact details or pass credentials.
- [ ] Simulate loss of network. Staff can tick the printed list, but
  cannot digitally admit by bypassing pass verification.
- [ ] Restore network and verify QR/special-code admissions for each
  provisional paper entry. Destroy paper when reconciled.
- [ ] Repeat with two gate attendants to check duplicate-entry safety.

## 10. Production/security/data

- [ ] Verify browser origin validation, HttpOnly/SameSite/secure cookies,
  CSP, event-scoped server authorisation and rate limits.
- [ ] No guest name/contact/token in application logs, exception traces,
  public URLs or browser analytics.
- [ ] Downloaded CSVs are no longer needed? Remove them securely.
- [ ] Publish privacy policy; set explicit data retention/erasure rules
  for guest lists, phone, emails, RSVP answers and audit histories.
- [ ] Check WCAG keyboard, semantics, readable forms and mobile layouts.
- [ ] Review performance with hundreds of guests and 2–3 simultaneous
  staff check-in devices.
- [ ] Configure external API/worker alerts, errors, queue monitoring,
  deployment health probes and backpressure.
- [ ] Test encrypted DB backups, full restore, migration rollback plan
  and environment secret rotation procedure.
- [ ] Conduct dependency/security scan and manual threat review.
- [ ] Obtain final release sign-off and document known limitations.

## 11. Sprint 20 advanced feature checks (mandatory)

- [ ] Browser camera permission policy permits same-origin scanning over HTTPS.
- [ ] Prepare a 48h-limited offline roster with a separate 12+ character
  passphrase, close page, disconnect and reopen the cached route.
- [ ] Wrong passphrase cannot decrypt stored guest/credential data.
- [ ] Valid QR and manually entered special codes match only eligible guests.
- [ ] Offline scans are provisional, survive browser restarts and synchronize
  via the normal authenticated live check-in API.
- [ ] Two disconnected devices scanning the same guest do not create
  duplicate central admissions after they synchronize.
- [ ] Revoke an invitation while a device is offline; the server rejects it
  during reconciliation.
- [ ] Expired manifests block new local scans but keep pending scans
  available for safe reconciliation and device wipe.
- [ ] Drag, resize, reorder, rotate and style invitation blocks.
- [ ] Upload bounded PNG/JPG/WebP images; reject SVG and oversized input.
- [ ] Reopen saved freeform draft, publish v2, verify v1 immutable.
- [ ] EMAIL_SAFE_RETRY_ENABLED=false prevents automatic REVIEW replay.
- [ ] With opt-in and Resend, fresh ambiguous sends use the same stable
  idempotency key inside 20h, never sending duplicates.
- [ ] Gmail, Twilio/WhatsApp, expired idempotency windows, older jobs
  missing firstAttemptAt and invalid Resend 409/422 stay manual REVIEW.
- [ ] Test real mail provider 24h idempotency behaviour in staging.
- [ ] Confirm all critical cases in
  docs/COMPLETE-E2E-MANUAL-TEST-PLAN.md have a recorded PASS.

- [ ] Recheck the findings in `docs/POST-SPRINT20-ACCEPTANCE-FIXES.md`,
  including real Resend signed receipt callbacks and unified automatic email
  history, guest paging and interactive but non-authoritative roll-call ticks.

## Exit criteria

All critical paths pass in staging; no unresolved high/critical security
or data-integrity defects; delivery consent/retries behave safely; backup
restore demonstrated; operational runbook and domain/hosting decisions
approved. Any untested Twilio/WhatsApp flow remains **disabled** at
deployment rather than represented as production ready.
