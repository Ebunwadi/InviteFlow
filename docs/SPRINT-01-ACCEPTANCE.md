# Sprint 1 acceptance criteria

| ID | Acceptance condition | How to verify |
|---|---|---|
| S1-01 | Development stack starts | `npm run db:up`, `npm run dev` |
| S1-02 | Health endpoint checks database | `curl http://localhost:8001/api/v1/health` |
| S1-03 | New user can register | Register at `/register`, inspect DB |
| S1-04 | Login works with valid credentials | Sign out and sign in at `/login` |
| S1-05 | Incorrect passwords are rejected | Attempt invalid login |
| S1-06 | Unknown session cannot read `/auth/me` | Unauthenticated request returns 401 |
| S1-07 | Logout revokes previous session | After signout, old session receives 401 |
| S1-08 | Browser has HttpOnly session cookie | Inspect developer tools, cookie not JS-readable |
| S1-09 | Password is not stored as plaintext | Inspect `users.password_hash` in PostgreSQL |
| S1-10 | Typecheck, tests and build pass | `npm run typecheck && npm test && npm run build` |

**Status as packaged:** Code and test files authored; dependency installation,
runtime execution and end-to-end acceptance testing remain unverified in this
offline environment. Mark each condition only after executing on a machine
with npm registry access and Docker.
