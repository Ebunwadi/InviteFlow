# ADR-001 — Session-based authentication

**Status:** Accepted for Sprint 1  
**Date:** 2026-11-08

## Context
InviteFlow is primarily a browser-based application. Organisers must sign in,
while guests will later access invitations via limited-purpose invitation tokens.

## Decision
- Use email + Argon2id passwords for the initial development implementation.
- Issue opaque 256-bit session tokens after successful login.
- Store only SHA-256 hashes of tokens in the PostgreSQL `sessions` table.
- Use HttpOnly, SameSite=Lax cookies, Secure in production, no browser localStorage.
- Proxy `/api/v1` through Next.js so browser requests are same-origin.
- Revoke sessions in the database during logout and respect expiry on every request.
- Check supplied Origin for state-changing requests; require JSON body validation.
- Add stricter production controls (verified email, password reset, abuse protections,
  session management, CSRF review) before external user onboarding.

## Consequences
- Every protected request does a database session lookup. This is acceptable at MVP
  scale and enables immediate revocation.
- Authentication and guest invitation credentials remain separate.
- Local browser uses `inviteflow_session`; HTTPS production uses `__Host-inviteflow_session`.
- Local runs require PostgreSQL to be available.

## Alternatives considered
- LocalStorage JWT: rejected because browser-accessible tokens increase impact of XSS.
- External managed auth: viable later, but introduces a provider dependency/cost and
  a different integration during initial learning-focused development.
