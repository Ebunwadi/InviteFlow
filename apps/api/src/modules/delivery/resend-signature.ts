import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Verify Resend's Svix-compatible signature over the EXACT raw body.
 * The signed input is "<svix-id>.<unix-time>.<body>", HMAC-SHA256
 * with the base64 key following whsec_. Reject replay outside five minutes.
 */
export function verifyResendWebhook(
  raw: Buffer, headers: {
    id?: string; timestamp?: string; signature?: string;
  }, secret: string | undefined, now = Date.now(),
): boolean {
  if (!secret?.startsWith('whsec_') || secret.length > 256 ||
      !headers.id || headers.id.length > 150 ||
      !headers.timestamp || !/^\d{10}$/.test(headers.timestamp) ||
      !headers.signature || headers.signature.length > 1000 ||
      raw.length === 0 || raw.length > 100_000) return false;
  const seconds = Number(headers.timestamp);
  if (!Number.isSafeInteger(seconds) ||
      Math.abs(now - seconds * 1000) > 5 * 60_000) return false;
  const key = Buffer.from(secret.slice(6), 'base64');
  if (key.length < 16) return false;
  const digest = createHmac('sha256', key)
    .update(headers.id + '.' + headers.timestamp + '.')
    .update(raw).digest();
  return headers.signature.split(' ').some(item => {
    if (!item.startsWith('v1,')) return false;
    const base64 = item.slice(3);
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return false;
    const candidate = Buffer.from(base64, 'base64');
    return candidate.length === digest.length &&
      timingSafeEqual(candidate, digest);
  });
}
