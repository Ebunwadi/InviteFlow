# Sprint 4 — Guest management, secret links and manual sharing

## Goal

Turn a published invitation design into private, party-specific links that organisers can share manually. RSVP responses remain Sprint 5.

## Models

```
Event
 ├── EventSession (ceremony / reception / other)
 ├── DesignPublication (immutable v1, v2, ...)
 └── GuestParty (e.g. Okafor Family; 3 seats)
      ├── Guest (Ada)
      ├── Guest (Chidi)
      ├── SessionEligibility (ceremony only)
      └── Invitation (secret token, publication version)
```

## Code reading order

1. `apps/api/prisma/schema.prisma` and migration `20261110000100_guests_and_invitations`.
2. `apps/api/src/modules/guests/dto/guest-party.dto.ts`: strict REST payloads.
3. `csv-parser.ts`: quoted CSV and grouping validation.
4. `invitation-token.ts`: cryptographic link issuance and verification (token hash stored; raw token never persisted).
5. `guests.service.ts`: organiser ownership, guest CRUD, atomic CSV, publication-pinned links and minimal public projection.
6. `guests.controller.ts`: guarded organiser routes and throttled public resolver.
7. `apps/web/src/components/guest-party-form.tsx` and the `guests/page.tsx` dashboard.
8. `apps/web/src/app/invite/[token]/page.tsx`: noindex page, shared invitation renderer.

## Setup

```bash
git fetch origin
git checkout feature/sprint-04-guests-and-invitations
npm ci
npm run db:up
npm run db:generate
npm run db:migrate
```

Generate a stable, **private** token key:
```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```
Place it in `apps/api/.env` as `INVITATION_LINK_SECRET=...`. Keep the key safe and unchanged between restarts. Never commit a real key.

Start `npm run dev`. Open `http://localhost:3000/dashboard`, choose a published event and click **Manage guests**.

## Try these scenarios

1. Create `The Okafor Family` with Ada and Chidi, allowed seats 3, and select only the Ceremony session.
2. Publish the invitation design first. Create a private link for that party.
3. Copy the link into an incognito window. No login is required; the invitation shows Ceremony but **not Reception**, and no contact phone/email.
4. Click WhatsApp to open the prefilled share message. Nothing is sent automatically.
5. Publish design v2 after changing the event. Previously issued links still show v1. Explicitly update the party's link to point to v2; the old URL should now fail.
6. Revoke a link, verify it fails, issue again and verify the new link works.
7. Archive the event, verify guest links no longer work; restore the event to reactivate non-revoked links.
8. Import a CSV with multiple lines for one party, verify the names are grouped. Do not import the same CSV twice.

## Example CSV

```csv
party,guest,seats,phone,email
Okafor Family,Ada Okafor,3,+2348012345678,ada@example.com
Okafor Family,Chidi Okafor,3,+2348012345678,ada@example.com
Jane Smith,Jane Smith,1,,
```

## API

### Owner-only (session cookie + SessionGuard)
- `GET, POST /api/v1/events/:eventId/guest-parties`
- `PATCH, DELETE /api/v1/events/:eventId/guest-parties/:partyId`
- `POST /api/v1/events/:eventId/guest-parties/import`
- `POST /api/v1/events/:eventId/guest-parties/:partyId/issue`
- `POST /api/v1/events/:eventId/guest-parties/:partyId/revoke`

### No login
- `POST /api/v1/public/invitations/resolve` with JSON `{"token":"..."}`

The resolver returns only safe event/design content, selected sessions, named party guests, seat allowance and design publication version.

## Deferred to Sprint 5

The public invitation is **view-only**. No RSVP, no consumption of seats, no email delivery, no guest account, no event-level capacity allocation or acceptance guarantees have been implemented yet.
