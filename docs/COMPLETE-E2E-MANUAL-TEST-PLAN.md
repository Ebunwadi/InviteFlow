# InviteFlow — Complete Manual End-to-End Test Plan (Sprints 1–20)

> **Do this before deployment.** Execute on a staging/test environment
> with real HTTPS, a disposable PostgreSQL database, and email/SMS recipients
> you own. Record each result as PASS / FAIL / BLOCKED, including date,
> browser, device, tester, actual result and sanitized screenshot/log.
> Never paste live session cookies, private invitation links, QR pass
> secrets, reset tokens, API keys or personal data into issue trackers.

## Test setup and data

Recommended environment:
- Node 22+, Postgres 16, Prisma migrations applied, web/API healthy.
- First run in Chrome or Edge desktop, then Android Chrome and Safari/iOS
  where available; include one older/smaller phone.
- HTTPS staging URL using the exact intended production reverse-proxy
  configuration. Use localhost only for initial development.
- Preview email mode for safe local tests; a separate staging provider test
  phase using Resend/Gmail and approved Twilio test recipients.
- EMAIL_SAFE_RETRY_ENABLED=false and PHONE_WORKER_ENABLED=false initially.
- **Two independent devices** for simultaneous online/offline check-in,
  each with a separate encryption passphrase.
- A second browser/private window for public guest invitation flows.

Create these fixtures:
- Organiser O (owner), co-organiser C, supervisor S and unrelated owner X.
- Event A: wedding with ceremony and reception sessions (different venues).
  Create at least 12 guest parties including one family with 2 named
  guests + 1 allowed plus-one, one declined, one pending, two guests
  intentionally sharing a phone/email, and a 2-seat table.
- Event B: another event owned by X, used for access isolation tests.
- A session starting roughly 3 hours from now for real gate scans and
  offline snapshot testing, a future session >48 hours away to test
  pass-release restrictions, and a disposable session with an RSVP
  deadline already passed to test closure.
- Distinct test email inboxes and, for provider testing, verified phone
  numbers you control.

## A. Infrastructure and account journey

- [ ] A01 — Start DB, run migrations, generate Prisma, launch web and API.
  **Expect:** no migration errors; /health/live and /health/ready report OK.
- [ ] A02 — Open web in a clean browser and register O.
  **Expect:** successful registration and protected session.
- [ ] A03 — Test account email verification with the actual configured
  email provider. **Expect:** token works as designed; expired/reused
  links fail; browser email preview scanners do not consume actions.
- [ ] A04 — Test bad password, sign out, sign back in and session refresh.
  **Expect:** wrong credentials rejected; logout clears access; active
  sessions follow configured sliding/absolute expiry rules.
- [ ] A05 — Use "forgot password" for O; open reset link; change password.
  **Expect:** old password fails, new password works; token cannot replay.
- [ ] A06 — Remove cookie, use expired session, then open owner APIs.
  **Expect:** no data returned; reauthentication required.
- [ ] A07 — Verify headers/cookies behind HTTPS reverse proxy.
  **Expect:** HttpOnly, Secure, appropriate SameSite, no mixed-content
  requests; API internal URL is not exposed to browsers.

## B. Event lifecycle and sessions

- [ ] B01 — Create draft Event A as a wedding, with title, description,
  timezone, RSVP deadline and capacity. **Expect:** draft saved.
- [ ] B02 — Add ceremony and reception, different start/end times and
  venues. **Expect:** correct timezone conversion and published dates.
- [ ] B03 — Try invalid end times/timezones and capacities.
  **Expect:** server rejects invalid values with usable feedback.
- [ ] B04 — Edit draft, publish event, archive, restore.
  **Expect:** changes persist; archived event is read-only.
- [ ] B05 — Edit a published session/venue.
  **Expect:** revision recorded; changes do not overwrite already
  published invitation snapshots.
- [ ] B06 — Create Event B under owner X.
  **Expect:** O cannot enumerate/edit/read B (and vice versa).

## C. Invitation studio — legacy and Sprint 20 freeform

- [ ] C01 — Use each classic template, edit headline/body/colour and
  preview mobile/desktop. **Expect:** layout and text are correct.
- [ ] C02 — Save draft and publish version 1.
  **Expect:** immutable publication; guests resolve pinned v1.
- [ ] C03 — Select "Start drag-and-drop design".
  **Expect:** initial heading, message, date and venue blocks appear.
- [ ] C04 — Drag each block horizontally/vertically.
  **Expect:** elements move independently and remain within canvas.
- [ ] C05 — Resize corner handle and use arrow keys (Shift + arrow).
  **Expect:** width/height and position update without overflow.
- [ ] C06 — Add 2 headings, 2 texts, ornament, date and venue blocks.
  **Expect:** each can be selected, edited, repositioned and deleted.
- [ ] C07 — Adjust font, size, alignment, colour and rotation.
  **Expect:** guest preview reflects all changes on phone and desktop.
- [ ] C08 — Use Bring forward / Send back with overlapping elements.
  **Expect:** visual order updates and persists.
- [ ] C09 — Upload a typical 3–8 MB PNG/JPG/WebP camera photo and drag/resize it.
  **Expect:** it automatically compresses to ≤350 KB of stored image data;
  preview, save, publication and guest link work without 413 errors.
- [ ] C10 — Upload over 10 MB, SVG or invalid image content.
  **Expect:** source rejected; no executable content saved.
- [ ] C19 — Select text/image, press Delete; Undo/Redo, then use
  keyboard Delete/Backspace and Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z.
  **Expect:** every change is recoverable in this editor session,
  and an entire pointer drag/resize is one undo step.
- [ ] C11 — Add text resembling HTML/JS such as
  <script>alert('x')</script> (as literal text only).
  **Expect:** displays as text; it never executes.
- [ ] C12 — Save freeform design; reload browser and reopen editor.
  **Expect:** exact positions, sizes, colours, images and layer order persist.
- [ ] C13 — Publish freeform version 2 and issue a new private link.
  **Expect:** guest sees v2 layout; an earlier v1 link retains v1
  until explicitly reissued.
- [ ] C14 — Edit version 2 draft without republishing.
  **Expect:** old published invitation stays unchanged.
- [ ] C15 — View historical design versions; return to current draft.
  **Expect:** history is read-only, no accidental edits.
- [ ] C16 — Confirm switching back to classic layout deletes only
  the *draft* freeform elements, not earlier publication snapshots.
- [ ] C17 — Test iPhone/Android small viewport and zoom.
  **Expect:** readable invitation and no broken RSVP interactions;
  note clipping at extreme element positions as a usability defect.
- [ ] C18 — Test keyboard-only access to controls and contrast.
  **Expect:** focus visible and controls usable without mouse.

## D. Guest management and invitation links

- [ ] D01 — Add 12 guest parties, including couples and families with
  different seat allowances and session eligibility.
  **Expect:** correct named guests, seats and permissions.
- [ ] D02 — Import CSV with multiple family rows.
  **Expect:** correct grouping; malformed/oversized CSV rejected.
- [ ] D03 — Search by party, guest name, email and phone; filter by
  RSVP status. **Expect:** correct results.
- [ ] D04 — Create intentional name/contact duplicate.
  **Expect:** warning shown, but no automatic destructive merge.
- [ ] D05 — Generate private invitations for selected groups in a batch.
  **Expect:** working links, no silent mass send, max-25 policy enforced.
- [ ] D06 — Copy/share one private invitation via a test email or
  manual WhatsApp link. **Expect:** only intended party identified.
- [ ] D07 — Edit only a guest's contact details.
  **Expect:** existing RSVP/guest IDs/seat allowance preserved.
- [ ] D08 — Revoke one invitation link, attempt to use old link.
  **Expect:** old link fails. Reissue and verify new one works.
- [ ] D09 — Archive an event.
  **Expect:** previously issued private invitations cannot be used
  while archived, per existing policy.
- [ ] D10 — Attempt to visit another event's guest management URL.
  **Expect:** event isolation enforced server-side.

## E. RSVP, deadlines, seating and corrections

- [ ] E01 — Open invitation in guest browser without registering.
  **Expect:** event details and personalised party names appear.
- [ ] E02 — Accept for one named person and permitted plus-one,
  select ceremony only/reception only independently.
  **Expect:** only eligible sessions and allowed seats accepted.
- [ ] E03 — Try exceeding named/plus-one allowance and selecting an
  uninvited session. **Expect:** server refuses.
- [ ] E04 — Add required text and single-choice RSVP questions.
  **Expect:** guest form shows them per party, not per attendee.
- [ ] E05 — Attempt acceptance with required answers blank, invalid
  choice or foreign event question ID.
  **Expect:** rejected without altering response.
- [ ] E06 — Enter dietary/accessibility information, submit, reopen.
  **Expect:** answers are present, editable and exported only to managers.
- [ ] E07 — Disable a question.
  **Expect:** it disappears for future edits; stored answers remain in
  permitted report exports.
- [ ] E08 — Decline, then try again after the RSVP deadline.
  **Expect:** decline saved before deadline; late update refused.
- [ ] E09 — Test two simultaneous guests competing for last allowed
  event/session seat. **Expect:** never overbook.
- [ ] E10 — Correct RSVP as organiser with audit reason.
  **Expect:** audit trail, new revision and current state updated.
- [ ] E11 — Create tables for ceremony and reception, capacities 2/10.
  **Expect:** tables and session scope persist.
- [ ] E12 — Seat the same person differently in each session.
  **Expect:** separate table assignments.
- [ ] E13 — Attempt to overfill or assign reception attendee to
  ceremony-only table. **Expect:** rejected.
- [ ] E14 — Reduce table capacity below assigned guests or delete an
  occupied table. **Expect:** rejected.
- [ ] E15 — Change an RSVP after seating.
  **Expect:** no stale attendee/table assignments remain.
- [ ] E16 — Print seating and export seating, answers, RSVP attendee
  and party CSV reports. **Expect:** totals correct; no Excel formula
  injection from user-controlled text (e.g. =SUM(A1:A2)).

## F. Team roles

- [ ] F01 — Invite C by email (without an existing account).
  **Expect:** new account setup flow accepts name/password securely.
- [ ] F02 — Invite S as supervisor and verify login.
  **Expect:** supervisor sees roster and gate tools only.
- [ ] F03 — C manages guests/design/sessions where allowed, but
  cannot grant co-organiser privileges if role restriction applies.
- [ ] F04 — S tries to open designer, sensitive RSVP answers,
  email recipients, operations dashboard and raw contact exports.
  **Expect:** denied by API, not just hidden buttons.
- [ ] F05 — S opens offline gate and roll call for assigned Event A.
  **Expect:** allowed, without contact details or invitation secrets.
- [ ] F06 — X tries Event A endpoints; revoked C/S tries their old links.
  **Expect:** denied.

## G. Email delivery, templates and campaigns

- [ ] G01 — Create/edit/disable organiser-managed invitation, reminder
  and event-update templates. **Expect:** configured content is used for
  event messages without code changes. Verification/password-reset
  templates are platform-managed, not editable by organisers.
- [ ] G02 — In preview mode, queue an invitation email.
  **Expect:** PREVIEWED only; no real external message sent.
- [ ] G03 — In staging Resend mode, send to an inbox you own.
  **Expect:** real email received and private link opens correctly.
- [ ] G04 — Verify queue updates without manual refresh where supported.
  **Expect:** QUEUED → PROCESSING → ACCEPTED/PREVIEWED/FAILED/REVIEW.
  ACCEPTED is not proof of inbox delivery.
- [ ] G05 — Submit expired/revoked invitation or changed address after
  queuing. **Expect:** worker cancels invalid outgoing email.
- [ ] G06 — Opt into reminders/updates, verify consent email, change
  opt-in and unsubscribe. **Expect:** only active verified consent receives.
- [ ] G07 — Schedule/cancel an event reminder/update.
  **Expect:** correct recipients, timing, delivery statistics and stop
  conditions.
- [ ] G08 — Test 48-hour QR pass email on a disposable near-term session.
  **Expect:** eligible accepted/opted-in guests get valid QR PNG and
  backup special code, others do not.
- [ ] G09 — Inspect Event operations.
  **Expect:** all email queues, failures, uncertain REVIEW and check-in
  counts correct without exposing recipient tokens.
- [ ] G10 — Retry definitively FAILED invitation email via dashboard.
  **Expect:** requeued; uncertain REVIEW cannot be manually replayed.

## G2. Post–Sprint 20 UX and delivery regression checks

- [ ] G11 — Load more than 200 parties and page through 25 at a time.
- [ ] G12 — Select 25 parties and confirm bulk link controls respect the limit.
- [ ] G13 — Compose a private Email link from the guest list when an email exists.
- [ ] G14 — Choose Reminder/Event update from Email Centre; the existing
  consent-aware campaign composer should open without sending prematurely.
- [ ] G15 — Verify auto-sent QR passes, reminders and team/guest notifications
  appear in the unified event email history, alongside invitation emails.
- [ ] G16 — Configure a signed Resend webhook, verify a delivered callback,
  and reject forged/expired signatures. Gmail cannot verify final delivery.
- [ ] G17 — Confirm retired account template editor/API cannot be used.
- [ ] G18 — Check public sprint copy is gone; guests never need accounts.
- [ ] G19 — Check numeric DD/MM/YYYY timestamps and click paper roll-call ticks;
  ensure ticks are not recorded as digital admissions.
- [ ] G20 — Designer must have obvious entry to drag, resize, upload and style.
- [ ] G21 — Check phone-delivery explanation and pass-availability refresh.

## H. Sprint 20 automatic uncertain email recovery (Resend only)

**Use the disposable staging mailboxes and an HTTP fault-injection
proxy/test double. Do NOT intentionally interrupt real live guests.**

- [ ] H01 — Leave EMAIL_SAFE_RETRY_ENABLED=false.
  Cause an ambiguous Resend response in staging.
  **Expect:** REVIEW remains; no automatic replay.
- [ ] H02 — Set EMAIL_DELIVERY_MODE=resend and
  EMAIL_SAFE_RETRY_ENABLED=true; create a fresh ambiguous test send.
  **Expect:** after backoff, worker retries with the exact same
  persisted idempotency key and payload.
- [ ] H03 — Simulate first request accepted by Resend but response
  lost to the app; retry within 20h.
  **Expect:** provider deduplicates: one actual message, and job resolves.
- [ ] H04 — Simulate provider 503 or worker crash after the first call.
  **Expect:** bounded recovery only while the first attempt is recent,
  with no more than 3 total attempts.
- [ ] H05 — Move first attempt outside 20h (test fixture).
  **Expect:** no auto retry; remains REVIEW.
- [ ] H06 — Test old job with missing firstAttemptAt.
  **Expect:** remains REVIEW.
- [ ] H07 — Test payload-conflict 409, definite 422 and consent revoked
  between attempts. **Expect:** no duplicate; no invalid send.
- [ ] H08 — Test Gmail/SMTP mode and Twilio SMS/WhatsApp ambiguity.
  **Expect:** no automatic uncertain-message replay.
- [ ] H09 — Repeat H02–H04 for account verification/reset, guest
  confirmation/welcome, scheduled campaign and QR-pass email queues
  where those flows can be exercised safely.
- [ ] H10 — Disable flag again after provider QA.
  **Expect:** no automatic REVIEW recovery.

## I. Phone consent and provider callbacks (only after approved Twilio setup)

- [ ] I01 — Verify correct/wrong/expired/reused SMS or WhatsApp OTP.
  **Expect:** only verified recipient can opt in.
- [ ] I02 — Opt in separately to SMS and WhatsApp.
  **Expect:** independent consent recorded.
- [ ] I03 — With approved sender/template, send 48-hour pass link to
  test number. **Expect:** valid secure link; no token logged.
- [ ] I04 — Check delivery callback signatures (valid/forged/replayed),
  wrong account SID and recipient mismatch.
  **Expect:** invalid webhooks rejected.
- [ ] I05 — Test DELIVERED, FAILED, UNDELIVERED and out-of-order
  provider callbacks. **Expect:** monotonic, idempotent receipt history.
- [ ] I06 — SMS STOP and START; WhatsApp STOP; provider 21610.
  **Expect:** global channel suppression, no implicit re-opt-in.
- [ ] I07 — Check opt-out affecting multiple events.
  **Expect:** blocked channel stays blocked until fresh verified consent.
- [ ] I08 — Leave phone features off at public launch if any real provider
  tests or compliance approvals have not been completed.

## J. Online gate QR check-in

- [ ] J01 — Set session to start roughly 3h from now; generate a valid
  entry pass for a confirmed party within release window.
- [ ] J02 — Scan QR code with live scanner or enter special code.
  **Expect:** party and per-person attendance choices appear.
- [ ] J03 — Admit only one attendee, not the whole party.
  **Expect:** exactly one check-in record and one audit action.
- [ ] J04 — Repeat the same QR on another device.
  **Expect:** already admitted (not duplicate record).
- [ ] J05 — Wrong session, forged QR, invalid code, declined RSVP or
  revoked invitation. **Expect:** no admission.
- [ ] J06 — Try code before release/entry windows and after close.
  **Expect:** refused.
- [ ] J07 — Reverse mistaken entry as manager with required reason.
  **Expect:** audited reversal; supervisor cannot reverse.
- [ ] J08 — Print paper emergency roll call.
  **Expect:** names only, no contact details or pass credentials.

## K. Sprint 20 FULL offline digital scanning — two-device test

**Do on HTTPS with the actual event-day devices. Use one guest with a
valid QR code and a second with a special code. Both devices should be
logged in to an authorised gate account while online.**

- [ ] K01 — Open Offline digital scanner on Device A (Chrome/Edge)
  and choose Event A session starting in 3h.
- [ ] K02 — Prepare with a 12+ character local passphrase.
  **Expect:** encrypted manifest, guest count, expiry and no contact data.
- [ ] K03 — Confirm service worker prepares gate route and static assets.
  Refresh page while still online and unlock saved roster.
- [ ] K04 — Switch Device A fully offline (airplane mode / disable Wi-Fi).
  Reload the bookmarked offline route.
  **Expect:** cached page opens; no API calls required to unlock.
- [ ] K05 — Enter wrong passphrase.
  **Expect:** decryption refused; no guest data shown.
- [ ] K06 — Unlock with the correct passphrase.
  **Expect:** guest names/eligible session appear, still offline.
- [ ] K07 — Scan valid guest QR through camera, if BarcodeDetector is
  supported; otherwise paste QR contents.
  **Expect:** correct party/attendee match via local hash.
- [ ] K08 — Enter lower-case/hyphenated backup special code.
  **Expect:** code normalises and matches.
- [ ] K09 — Enter random/wrong-session QR and code.
  **Expect:** not matched, no provisional admission.
- [ ] K10 — Record one attendee provisionally, leave another unmarked.
  **Expect:** pending encrypted record only, no server check-in yet.
- [ ] K11 — Try to mark same person twice on same device.
  **Expect:** rejected as duplicate locally.
- [ ] K12 — Close browser/reopen cached route offline, unlock with
  passphrase. **Expect:** pending scans persist in IndexedDB.
- [ ] K13 — Before sync, revoke that guest's invitation online from
  another device. Reconnect A and sync.
  **Expect:** server rejects revoked pass, marks REJECTED, no entry.
- [ ] K14 — Repeat K07–K12 with another still-valid test guest,
  then reconnect and sync.
  **Expect:** SYNCED / centrally admitted, check-in audit updated.
- [ ] K15 — Device B separately prepares an encrypted roster (with
  different passphrase). Both devices disconnect, scan SAME attendee
  and queue provisional admissions.
  **Expect:** each device may locally accept provisional record; on
  reconnect first server admission succeeds, second is already admitted,
  with no duplicate server record.
- [ ] K16 — Interrupt Wi-Fi mid-sync.
  **Expect:** completed results remain encrypted; pending can resume
  without losing data or silently duplicating admissions.
- [ ] K17 — Test manifest expiry with pending results.
  **Expect:** no new scans; existing results remain unlockable for sync.
- [ ] K18 — Test lost passphrase and explicit Clear device data.
  **Expect:** cannot decrypt; clear deletes local encrypted roster.
  Do NOT delete pending scans unless they have been reconciled or a
  supervisor accepts the loss.
- [ ] K19 — With a third phone/browser lacking BarcodeDetector, use
  manual code fallback. **Expect:** works without falsely claiming
  camera scanning support.
- [ ] K20 — Change RSVP, revoke team access or archive event while
  a device is offline. **Expect:** offline records may remain provisional,
  but server refuses invalid admission upon sync.
- [ ] K21 — Check browser DevTools Application > IndexedDB and Cache.
  **Expect:** no raw guest names, QR credentials or passphrase stored
  outside encrypted payload; no API responses cached by service worker.
- [ ] K22 — Check exact entry window behaviour and concurrent scanning
  with 2–3 attendants. **Expect:** no duplicate central check-ins.
- [ ] K23 — Delete encrypted rosters and printed sheets when event ends
  under your retention policy.

## L. Reporting, reliability and security

- [ ] L01 — Compare RSVP summary, seating count, operations dashboard,
  gate count and exported CSV for the same event.
  **Expect:** consistent metrics and sensible rounding.
- [ ] L02 — Generate CSV from guest-supplied =, +, - and @ values.
  **Expect:** formula escaping; no auto-execution on spreadsheet open.
- [ ] L03 — Test browser back/forward, rapid taps, duplicate submissions,
  slow network, refresh while saving, expired login during operation.
  **Expect:** recoverable errors and no duplicated records.
- [ ] L04 — Confirm no PII/credentials in logs, email delivery history,
  public invitation JSON, app cache or browser referrers.
- [ ] L05 — Test mobile/desktop responsiveness, keyboard navigation,
  focus indicators, colour contrast and reduced motion.
- [ ] L06 — Test account/session/rate-limit attacks, malicious file,
  invalid JSON, HTTP method misuse, CSRF/origin checks and forged API IDs.
- [ ] L07 — Test with hundreds of guests and concurrent RSVP/check-in.
  **Expect:** no overbooking, lost admission or performance collapse.
- [ ] L08 — Verify database TLS, encrypted backup, **actual restore**,
  migration upgrade plan, secret rotation and monitoring/alert routing.
- [ ] L09 — Verify GDPR notice, retention, right to erasure, lawful basis
  for messages, minimisation of dietary/accessibility data and
  secure deletion of exports/rosters.
- [ ] L10 — Run security dependency review, accessibility review,
  external provider compliance checks and smoke tests after deploy.

## Result log template

| Test ID | PASS/FAIL/BLOCKED | Browser/device | Actual result | Evidence/issue |
|---|---|---|---|---|
| A01 | | | | |
| C13 | | | | |
| H03 | | | | |
| K15 | | | | |

Use the same columns for every ID above, and include the exact issue URL
and severity: **P0 = cannot launch safely**, **P1 = important blocker**,
**P2 = post-launch polish**.

## Go / no-go criteria

- [ ] Every core organiser→invite→RSVP→entry→reporting path passes.
- [ ] No unresolved P0/P1 security, privacy or data-integrity defects.
- [ ] Concurrent gates never create duplicate server check-in rows.
- [ ] Offline provisional admissions are visibly distinct and always
  server-validated upon sync.
- [ ] Repeated uncertain Resend attempts produce at most one provider send
  inside the tested idempotency window; unsupported providers remain REVIEW.
- [ ] Database restore completed on a disposable staging database.
- [ ] Real phone messaging stays **disabled** unless provider/compliance
  acceptance testing has passed.
- [ ] Staging HTTPS, domain, secrets, backups, alerts and rollback plan signed off.

**Passing GitHub CI alone does not meet this go/no-go checklist.**
