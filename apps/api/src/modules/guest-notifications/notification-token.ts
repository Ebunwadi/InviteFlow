import {
  createHash, createHmac, randomBytes, randomUUID, timingSafeEqual,
} from 'node:crypto';

export type GuestNotificationAction = 'CONFIRM' | 'UNSUBSCRIBE';
const PATTERN = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})$/;

/**
 * Domain-separated HMAC. Reuse the existing, independently generated
 * ACCOUNT_ACTION_SECRET, not the invitation signing key. Never store the
 * raw confirmation or unsubscribe credential in PostgreSQL.
 */
function key(): string {
  const secret = process.env.ACCOUNT_ACTION_SECRET;
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32 || secret === 'CHANGE_ME') {
    throw new Error('ACCOUNT_ACTION_SECRET must contain at least 32 secret bytes');
  }
  return secret;
}

export function notificationNonce(): string {
  return randomBytes(32).toString('base64url');
}

export function notificationActionToken(
  action: GuestNotificationAction, id: string, nonce: string,
): string {
  const mac = createHmac('sha256', key())
    .update('guest-notifications:v1:' + action + ':' + id + ':' + nonce)
    .digest('base64url');
  return id + '.' + nonce + '.' + mac;
}

export function notificationTokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createNotificationCredential(
  id: string = randomUUID(), nonce: string = notificationNonce(),
) {
  return {
    id, nonce,
    verificationTokenHash: notificationTokenHash(
      notificationActionToken('CONFIRM', id, nonce),
    ),
    unsubscribeTokenHash: notificationTokenHash(
      notificationActionToken('UNSUBSCRIBE', id, nonce),
    ),
  };
}

/** Validate purpose, signature and shape before querying the database. */
export function parseNotificationToken(token: unknown, purpose: GuestNotificationAction):
  { id: string; tokenHash: string } | null {
  if (typeof token !== 'string' || token.length > 256) return null;
  const parts = PATTERN.exec(token);
  if (!parts) return null;
  const [, id, nonce, supplied] = parts;
  const expected = notificationActionToken(purpose, id, nonce).split('.')[2];
  if (!timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) return null;
  return { id, tokenHash: notificationTokenHash(token) };
}
