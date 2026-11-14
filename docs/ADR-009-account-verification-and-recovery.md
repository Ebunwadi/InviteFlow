# ADR-009 — Account verification, recovery and email queue

**Status:** Sprint 9 implementation; pending CI and operator QA.

## Context
InviteFlow has opaque, revocable server-side login sessions. Prior sprints
deferred email ownership verification and password reset. Sprint 7 invitation
delivery cannot be reused as an account recovery queue because invitation jobs
are tied to guest parties and private invitation links.

## Decision
- Dedicated `AccountActionToken` purpose (VERIFY_EMAIL or RESET_PASSWORD)
  with random nonce, server-side HMAC signature, SHA-256 token hash, expiry
  and single-use consumed timestamp.
- Dedicated `ACCOUNT_ACTION_SECRET`, independent of guest invitation signing.
  Production refuses start if missing/weak/equal to the invitation secret.
- Only an account's current email can receive actionable links. The worker
  checks current address, validity and purpose before sending.
- Account email jobs use the existing email provider in preview/resend modes.
  Jobs are claimed with a PostgreSQL conditional update; abandoned in-flight
  jobs enter REVIEW rather than sending duplicates.
- Account links in URL fragments are intentionally not sent to web servers.
  Clients strip the fragment and POST credentials in JSON to the API.
- Forgot-password responses never reveal account existence; IP throttling
  and per-account cooldown defend against routine abuse.
- Password reset uses a single transaction to consume the token, replace
  Argon2id password hash, revoke every login session and invalidate remaining
  action tokens.
- Already-signed-in unverified users can request verification through a
  guarded endpoint. Existing unverified users remain unverified.

## Trade-offs and launch gates
The provider may accept a request but not deliver it. No webhooks, verified
bounce status, SMS fallback or production deliverability claim is made here.
Throttling is currently process-local; horizontally scaled production needs
shared rate limits, edge/WAF policies and abuse monitoring. Explicit staging
mailbox tests and an operational support/recovery process are required before
public launch. Tokens can be derived only while the signing secret is stable;
rotation invalidates outstanding links. Old PREVIEWED jobs cannot be turned
into real sends without re-requesting a fresh link.
