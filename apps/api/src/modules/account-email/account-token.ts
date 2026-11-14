import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { AccountActionPurpose } from '../../generated/prisma/client';

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NONCE_RE = /^[A-Za-z0-9_-]{43}$/;
const MAC_RE = /^[A-Za-z0-9_-]{43}$/;

/** Separate from invitation signing, so account links can be rotated independently. */
function secret(): string {
  const key = process.env.ACCOUNT_ACTION_SECRET;
  if (!key || Buffer.byteLength(key, 'utf8') < 32 || key === 'CHANGE_ME') {
    throw new Error('ACCOUNT_ACTION_SECRET must contain at least 32 secret bytes');
  }
  return key;
}

export function newActionNonce(): string {
  return randomBytes(32).toString('base64url');
}

/** Reproducible HMAC-signed token: no plaintext credential is stored in PostgreSQL. */
export function actionToken(purpose: AccountActionPurpose, id: string, nonce: string): string {
  const mac = createHmac('sha256', secret()).update(purpose + ':' + id + ':' + nonce).digest('base64url');
  return id + '.' + nonce + '.' + mac;
}

export function actionTokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Signature verification precedes the database lookup; no invalid token is ever accepted. */
export function parseActionToken(value: string, purpose: AccountActionPurpose):
  { id: string; tokenHash: string } | null {
  if (typeof value !== 'string' || value.length > 256) return null;
  const parts = value.split('.');
  if (parts.length !== 3) return null;
  const [id, nonce, mac] = parts;
  if (!ID_RE.test(id) || !NONCE_RE.test(nonce) || !MAC_RE.test(mac)) return null;
  const expected = actionToken(purpose, id, nonce).split('.')[2];
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(mac))) return null;
  return { id, tokenHash: actionTokenHash(value) };
}
