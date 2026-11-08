# InviteFlow — Sprint 1

**Beautiful invitations. Meaningful celebrations.**

A multi-event invitation platform. This is the first implementation sprint:
Next.js frontend, NestJS backend, Prisma/PostgreSQL, registration, login,
server-side session enforcement, protected dashboard and basic tests.

> **Status:** Source scaffold, not yet runtime-verified. npm registry and Docker
> are unavailable in the packaging environment. Follow verification below.
> Authentication is for local development only until verification, password
> reset, production security review and deployment safeguards are completed.

## 1. Requirements

- Node.js 22 LTS (22.12+), npm 10+
- Docker Desktop / Docker Engine with Compose
- Internet access for the first `npm install`
- Cursor or VS Code (optional)

## 2. First-time setup

From the **root** of the extracted project:

```bash
# macOS / Linux
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.local.example apps/web/.env.local

npm install
npm run db:up
npm run db:generate
npm run db:migrate
npm run dev
```

On **Windows PowerShell**, replace the two `cp` commands with:

```powershell
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/web/.env.local.example apps/web/.env.local
```

Open:

- Frontend: http://localhost:3000
- Register: http://localhost:3000/register
- Dashboard: http://localhost:3000/dashboard
- API health: http://localhost:8001/api/v1/health

The development database has a deliberately local-only password and binds to
`127.0.0.1`. Never use these credentials in production.

## 3. Run checks

```bash
npm run db:generate
npm run typecheck
npm run lint
npm test
npm run build
```

CI uses the committed `package-lock.json` with `npm ci` for reproducible installs.
When dependencies change, update and commit the lockfile alongside the manifests.
Next.js generates `apps/web/next-env.d.ts` automatically via `next typegen`,
which runs before the frontend TypeScript check.

## 4. Useful commands

| Command              | Purpose                             |
| -------------------- | ----------------------------------- |
| `npm run dev`        | Start Next.js and NestJS together   |
| `npm run dev:web`    | Start frontend only                 |
| `npm run dev:api`    | Start backend only                  |
| `npm run db:up`      | Start local PostgreSQL              |
| `npm run db:down`    | Stop database (retains data volume) |
| `npm run db:migrate` | Apply development migrations        |
| `npm run db:studio`  | Open Prisma's database browser      |
| `npm run test`       | Run backend unit tests              |
| `npm run build`      | Compile backend and frontend        |

### Ports

- `3000`: Next.js website and same-origin `/api/v1` proxy
- `8001`: NestJS API
- `5432`: PostgreSQL, bound to localhost only

## 5. Architecture

```text
Browser :3000  --->  Next.js frontend
     |                 |
     |    /api/v1/*    | rewrite
     +-----------------+------> NestJS API :8001
                                      |
                                      v
                              PostgreSQL :5432
                               User + Session
```

The session cookie is HttpOnly and never exposed in localStorage.
Only the session token hash is saved in the DB. Guests do not have accounts;
invitation token flows will be built in Sprint 4.

## 6. API routes

- `GET /api/v1/health` — database health
- `POST /api/v1/auth/register` — register and issue session
- `POST /api/v1/auth/login` — verify password and issue session
- `GET /api/v1/auth/me` — protected user data
- `POST /api/v1/auth/logout` — revoke session and clear cookie

## 7. Known limitations and troubleshooting

- **`npm install` fails:** verify internet/DNS access; dependencies aren't bundled.
- **Port 5432 busy:** stop another PostgreSQL service or edit Compose and DB URL.
- **Database not ready:** check `docker compose ps` and `docker compose logs postgres`.
- **Prisma import missing:** run `npm run db:generate` after installing packages.
- **Dashboard redirects:** the session cookie may have expired, or the API/DB
  is down. Check the API health endpoint and browser network panel.
- **Email verification/reset:** deliberately deferred; do not onboard real users.
- **Environment changes:** restart both dev servers after editing env files.

## 8. Project documentation

- `docs/SPRINT-01-WALKTHROUGH.md` — detailed code and architecture explanations
- `docs/SPRINT-01-ACCEPTANCE.md` — testable completion criteria
- `docs/ADR-001-sessions.md` — why we chose opaque sessions

## 9. Next sprint

Sprint 2 will add the event domain, sessions/ceremonies, event ownership checks,
draft/publish state and event management dashboard.
