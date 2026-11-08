# Sprint 1 — Code walkthrough and decisions

## What works in this sprint

- A polished public landing page (`/`)
- Create account (`/register`)
- Sign in (`/login`)
- Session-protected organiser dashboard (`/dashboard`)
- Sign out, with the session revoked server-side
- A database-backed health check (`GET /api/v1/health`)
- Basic authentication tests and CI configuration

## Main folders

```text
apps/web/src/app/              Next.js App Router pages
apps/web/src/components/       Reusable UI, including the auth form
apps/web/src/lib/api.ts        Typed fetch helper and error handling
apps/api/src/modules/auth/     Registration, login, sessions, DTO validation
apps/api/src/database/         Injectable Prisma database service
apps/api/prisma/               Database models and initial SQL migration
packages/shared-types/        Future shared contract package
.github/workflows/            Continuous integration pipeline
```

## How a registration request works

1. The browser submits JSON to `/api/v1/auth/register` on Next.js port 3000.
2. Next.js forwards it to NestJS port 8001 using the rewrite in `next.config.ts`.
3. `ValidationPipe` validates `RegisterDto`, stripping/forbidding unknown fields.
4. `AuthService.register()` normalises email, hashes the password with Argon2id,
   inserts a User, then creates a database-backed session.
5. A random 256-bit token is created using Node's `crypto.randomBytes()`.
6. Only a SHA-256 hash of the token is stored in the Session table.
7. The API sets the original token in an HttpOnly cookie and returns only safe
   user data (id, email, displayName).
8. The frontend navigates to `/dashboard`.

## How dashboard protection works

`GET /auth/me` is guarded by `SessionGuard`. It reads the session cookie,
hashes its token, finds the active database session, checks expiry/revocation
and attaches only the public user fields to the request.

**Important:** The dashboard's client redirect is a user experience improvement,
not the security boundary. Protected API routes enforce authorisation on the
server. In Sprint 2, event controllers will always check event ownership.

## Why these commands

- `docker compose up -d postgres`: starts only PostgreSQL in the background.
- `npm install`: installs all workspaces from the root, creating one lockfile.
- `npm run db:generate`: generates Prisma's typed API based on `schema.prisma`.
- `npm run db:migrate`: runs migrations and updates PostgreSQL tables.
- `npm run dev`: runs the frontend and backend development watchers together.
- `npm run typecheck`: validates TypeScript without emitting files.
- `npm run test`: runs Jest authentication tests.
- `npm run build`: builds both deployable apps.

## Core code to study

- `apps/api/src/modules/auth/auth.service.ts`: password verification,
  token generation, persistence, signout/revocation.
- `apps/api/src/modules/auth/session.guard.ts`: server-side auth enforcement.
- `apps/api/src/modules/auth/dto/*.ts`: request validation via decorators.
- `apps/web/src/components/auth-form.tsx`: React controlled form and API calls.
- `apps/web/next.config.ts`: same-origin proxy to API.
- `apps/api/prisma/schema.prisma`: users and sessions relational model.

## Sprint 1 limitations (deliberately deferred)

- No events/guest creation yet: those are Sprints 2 and 4.
- Email verification and password reset are not implemented. Do not expose this
  registration flow to real users before completing those security controls.
- No production deployment, complete CSRF threat-model review, or email provider yet.
- No UI for managing sessions or deleting an account.
- No end-to-end browser/database integration test yet.
- Provider dependencies must be installed online before the project can execute.

## What to inspect in Cursor

Open the root folder and inspect code in this order:
`schema.prisma` → `main.ts` → `app.module.ts` → `auth.service.ts` →
`auth.controller.ts` → `session.guard.ts` → `next.config.ts` →
`auth-form.tsx` → `dashboard/page.tsx`.
