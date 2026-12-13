# Post–Sprint 20 acceptance notes — UX and email delivery

This is a consolidated review of the 11 findings raised during manual
acceptance testing. All changes remain on the fix branch until PR review.

1. **Public copy** — No milestone or "Sprint N" markers should remain in
   the homepage, organiser views or guest-facing screens.
2. **Security emails** — The organiser dashboard no longer allows editing
   verification/reset templates. Direct browsing to the retired route
   redirects to Dashboard. Direct API calls to account-email-templates
   return 404. New account verification and recovery messages always
   use platform-owned templates, even if legacy custom rows exist.
3. **Freeform invitation designer** — Designer has a prominent "Open
   drag-and-drop & image editor" action. Start the editor, upload a
   photo up to 10 MB (automatically compressed to 350 KB saved),
   drag/resize/reorder text and images, and use Delete/Undo/Redo.
   Validate shortcuts, save/reload and publish immutable v2 on mobile
   and desktop. Undo history lasts for this editor session only.
4. **Email invitation link** — Issue/retrieve a guest link, then use
   Email link when a contact email exists. The default mail app opens
   with a prefilled private URL; **the app does not send automatically**.
5. **Phone delivery** — If Twilio SMS/WhatsApp is disabled, guests see a
   clear optional-service explanation. Private invitation/QR is still
   accessible; verify genuine phone deliveries only after provider setup.
6. **Entry passes** — "Check for available passes" checks the 48-hour
   release window; it never rotates/reissues credentials. Confirm a
   guest sees the same pass when refreshing.
7. **Guest confirmation** — No link solicits registering or signing into
   InviteFlow on email preference confirmation or invalid invitation.
   RSVP access remains via private bearer invitation link.
8. **Pagination** — Create >200 parties. On Guests and Email Centre,
   show 25 parties per page with Next/Previous controls. Search/RSVP
   filters reset to first page. "Select all on this page" selects
   only the current page; bulk link cap of 25 remains in place.
9. **Unified email centre** — Manually queued invitation emails,
   scheduled QR-pass emails, campaigns (reminder/event update),
   guest confirmation/welcome and team invitations all appear in
   event-wide activity (latest 200). The category chooser supports
   personal invitation or navigating to authorised reminder/update
   campaign creation. Never directly send campaigns to guests who
   did not opt in.
10. **Dates** — Visible dates/timestamps are DD/MM/YYYY or
    DD/MM/YYYY HH:mm. Event timezones must stay correct. Browser-native
    datetime-local input widgets may render according to OS/browser
    locale; API ISO 8601 timestamps are unchanged.
11. **Paper roll call** — Checkboxes are interactive before printing.
    Ticks are only in React memory and do not create central admissions.
    Reloading or switching session resets them. Sync confirmed entries
    using the normal authenticated QR or backup-code workflow.

## Provider delivery confirmation: Resend

The sender's POST acceptance only means Resend queued a message.
Resend signed webhooks with **email.delivered** indicate acceptance by
the recipient's mail server, which is **not the same as being in the
recipient's inbox or being read**.

- Set `EMAIL_DELIVERY_MODE=resend`, `RESEND_API_KEY` and a verified
  sender. In Resend's dashboard, create a webhook with:
  `https://your-app.example/api/v1/webhooks/resend`.
- Subscribe to `email.delivered`, `email.delivery_delayed`,
  `email.bounced`, `email.failed`, `email.complained`.
- Copy the `whsec_...` signing secret into the API environment as
  `RESEND_WEBHOOK_SECRET`. Treat it as a secret; do not commit it.
- Configure the external HTTPS reverse proxy to retain original request
  bytes. Nest `rawBody:true` is used to verify signatures. Ensure the
  public webhook is reachable from Resend.
- Test a real delivered email, a valid bounce/delay event, a duplicate
  replay, invalid HMAC and a stale signed timestamp. Invalid signatures
  must be 401; accepted events should appear in the event email journal
  as separate verified status. Don't equate provider accepted with delivered.
- Gmail SMTP and older provider results without signed Resend receipts
  continue to say "not verified" rather than fabricating delivery proof.

## Manual go/no-go

- Sign in as organiser, supervisor, guest and unrelated organiser,
  check every scoped route for permissions, and perform the relevant
  11 tests on desktop and mobile.
- Confirm no guest security credentials leak into logs/exports or
  API history; only event managers see email recipient addresses.
- Run the full `docs/COMPLETE-E2E-MANUAL-TEST-PLAN.md`, including
  two-device offline check-in and real provider consent/STOP scenarios.
- Never deploy publicly on the basis of passing CI alone.
