import { createHash, randomBytes } from 'node:crypto';

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function createSessionToken(): string {
  // 256 bits of entropy; URL-safe and suitable for a secure cookie.
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function sessionCookieName(): string {
  return process.env.NODE_ENV === 'production'
    ? '__Host-inviteflow_session'
    : 'inviteflow_session';
}

export function sessionCookieOptions() {
  const rawDays = Number(process.env.SESSION_DAYS ?? 7);
  const days = Number.isFinite(rawDays) && rawDays >= 1 && rawDays <= 30 ? rawDays : 7;
  return {
    httpOnly: true as const,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/' as const,
    maxAge: days * 24 * 60 * 60 * 1000,
  };
}
