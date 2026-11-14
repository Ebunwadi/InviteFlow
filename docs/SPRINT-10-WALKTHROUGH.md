# InviteFlow Sprint 10 — Email Template Studio

## Status and scope

Sprint 9 is merged; Sprint 10 is a **draft feature branch**. Organisers can edit, preview and save per-event email templates for Invitation, Reminder and Event update. Only the Invitation category is connected to real email delivery in Sprint 10. Reminders and update messages **are not sent yet**; sending schedules, subscription consent, unsubscribing and delivery workflows follow in later sprints. Account verification and recovery templates remain system-controlled.

## Additional Sprint 10 improvements

- **Email delivery statuses update automatically**, without pressing Refresh.
  After Send, the new QUEUED job appears immediately. While the API worker
  processes it, the page polls the authenticated status endpoint every
  2 seconds; when idle, it polls every 15 seconds. Hidden tabs pause
  refreshing and catch up when visible. Provider ACCEPTED still does **not**
  guarantee recipient inbox delivery.
- **Independent custom template cards:** InviteFlow always shows three
  built-in workflow cards: **Invitation**, **Reminder**, **Event Update**.
  **New template** is a peer of those cards. Click it, enter a name such as
  **Thank You Email**, then click Create. The new CUSTOM template appears as
  a **fourth top-level card**, not a design nested under Invitation or any
  other built-in type. You may add further cards, edit/rename them, preview,
  and delete them. Custom cards currently support design and preview only;
  ad-hoc sending of custom emails is a future workflow.
- Previously saved alternative invitation/reminder/update designs also appear
  as their own top-level cards for backward compatibility. Their active
  design remains the built-in workflow card; **Use for sending** is available
  only on these *workflow-linked* alternatives. It is not shown for
  independent CUSTOM templates.
- Existing queued jobs retain a frozen template snapshot even if its saved
  design is edited, deactivated or deleted. Only one template per event
  and purpose is active for new queued messages.
- Existing Sprint 10 installations use forward-only migrations
  `20261114000300_multi_email_templates` (preserves existing named designs)
  and `20261114000400_standalone_custom_email_templates`
  (adds CUSTOM without modifying any existing templates or queued jobs).
- Ownership checks, immutable queued snapshots, name uniqueness per
  purpose, version checks, and an active-template uniqueness constraint
  are enforced by the API/database.

## Walkthrough

1. Open your event dashboard → **Email templates**.
2. Select Invitation, Reminder or Event update.
3. Change the subject, inbox preheader, heading, body message, button text, footer, layout, accent/background colours.
4. Click an available variable chip to insert it into the message. Click **Preview changes** to render the draft in a sandboxed frame with fictitious recipient data.
5. Click **Save template**. The first saved version is v1. Later edits become v2, v3 and so on, with an optimistic concurrency check so two browser tabs cannot overwrite each other silently.
6. Click **Email delivery** and queue a new invitation. It uses the saved Invitation design, or the built-in default if none has been saved. Clicking Preview or Save **does not send an email**.
7. Existing queued deliveries keep a frozen copy of their template design; changing a saved template does not change those queued emails.

## Variables

- `{{guest_name}}` — invited party/family name
- `{{event_name}}` — event title
- `{{event_date}}` — first eligible session date from the guest's pinned invitation publication, in the event timezone
- `{{venue_name}}` — first eligible session venue from that publication
- `{{invitation_link}}` — current private bearer link, allowed in message/footer only; the CTA always links to it

Unknown and malformed variables fail validation. Private links may not appear in email subject or preheader. Organiser-controlled values are plain text only; the renderer escapes HTML after substitution. Curated layouts and validated six-digit HEX colours prevent arbitrary HTML/script/CSS injection.

## Key files and architecture

- `apps/api/prisma/schema.prisma` and migration `20261114000200_event_email_templates`: event-owned templates, purposes, layouts, versioning, nullable template snapshot on invitation jobs.
- `apps/api/src/modules/email-templates/email-template-renderer.ts`: safe variables, defaults and responsive HTML/plain-text email rendering.
- `email-templates.service.ts` and `email-templates.controller.ts`: organiser-guarded list, preview, save and conflict detection; archived events are read-only.
- `apps/api/src/modules/delivery/email-delivery.service.ts`: freezes current Invitation design and version in queue data, but never stores the raw link.
- `apps/api/src/modules/delivery/email-worker.service.ts`: validates the current guest invitation, derives the private URL just before sending, and renders the frozen design. Older pre-Sprint-10 jobs without a snapshot use the legacy renderer.
- `apps/web/src/app/dashboard/events/[eventId]/email-templates/page.tsx`: editable template studio and isolated iframe preview.

### Private API

All routes are owner-scoped and require the organiser's authenticated session:

- GET `/api/v1/events/:eventId/email-templates` — three fixed workflow templates plus any independently created CUSTOM templates and saved alternatives; defaults appear as virtual v0 until first save.
- POST `/api/v1/events/:eventId/email-templates/saved` — create new named template with purpose CUSTOM.
- PUT/DELETE `/api/v1/events/:eventId/email-templates/saved/:templateId` — edit/delete that saved template (version checked for edits).
- POST `/api/v1/events/:eventId/email-templates/saved/:templateId/activate` — choose an alternative for a built-in workflow; CUSTOM templates cannot activate automatic sending.
- PUT `/api/v1/events/:eventId/email-templates/:purpose` — save structured content with `expectedVersion`, returns new version; conflicts return HTTP 409.
- POST `/api/v1/events/:eventId/email-templates/:purpose/preview` — sample HTML/text; never sends.

Purpose values are INVITATION, REMINDER, EVENT_UPDATE and CUSTOM. CUSTOM is an independent template type, not an automated sending purpose. All field lengths and layout/colour values are server-validated.

## Local QA

1. Pull `feature/sprint-10-email-template-studio`, run `npm ci`, `npm run db:up`, `npm run db:generate`, `npm run db:migrate`, and `npm run dev`.
2. Keep your existing Gmail SMTP and localhost development configuration from Sprint 9 in `apps/api/.env`. Never commit Google App Passwords.
3. Edit an Invitation template, preview, save it and send a **new** invitation to a test inbox from the Email delivery screen. Confirm its subject, personalised message, branding/button, and working RSVP link.
4. Save v2 of the template, then send to another guest. Already-queued jobs retain their original design.
5. Test invalid placeholders, guest names containing HTML-like text, editing in two tabs, and access from an unrelated organiser.
6. Confirm Reminder and Event update previews never send real messages.

## Deliberate constraints

- Multiple saved designs are supported per event, with up to 30 saved templates.
- CUSTOM templates do not send emails yet; new send APIs will need a separate consent/recipient and abuse-control review.
- Built-in workflows continue to use only their active, workflow-linked designs.
- A real invitation URL is not stored in template snapshots; token is generated when delivered.
- Provider ACCEPTED is not proof of recipient inbox delivery; uncertain sends remain REVIEW.
- No scheduling/marketing/subscription capability is created by editing a template.
- Additional live browser QA and pre-launch privacy/security reviews remain necessary.
