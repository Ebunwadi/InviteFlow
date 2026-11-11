import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { InternalServerErrorException } from '@nestjs/common';

const TOKEN_PATTERN = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/;

/** Do not hardcode a production secret or log invitation URLs. */
function key(): string {
  const secret = process.env.INVITATION_LINK_SECRET;
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new InternalServerErrorException(
      'INVITATION_LINK_SECRET must be configured with at least 32 random bytes',
    );
  }
  return secret;
}

function signature(id: string, nonce: string): string {
  return createHmac('sha256', key()).update(id + ':' + nonce).digest('base64url');
}

/** Create a bearer token from a random invitation ID, nonce and server-only secret. */
export function createInvitationCredential(id: string = randomUUID()) {
  const nonce = randomBytes(24).toString('base64url');
  const token = id + '.' + signature(id, nonce);
  return { id, nonce, tokenHash: hashInvitationToken(token), token };
}

/** The SHA-256 token hash is the only token-derived value stored with the invitation. */
export function hashInvitationToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

/** Re-create an existing active link without storing its raw bearer token. */
export function invitationToken(id: string, nonce: string) {
  return id + '.' + signature(id, nonce);
}

/** Check a supplied token and a stored hash with constant-time comparisons. */
export function verifyInvitationToken(token: string, id: string, nonce: string, storedHash: string) {
  const match = TOKEN_PATTERN.exec(token);
  if (!match || match[1] !== id) return false;
  const expected = Buffer.from(invitationToken(id, nonce));
  const supplied = Buffer.from(token);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return false;
  const expectedHash = Buffer.from(storedHash, 'hex');
  const actualHash = Buffer.from(hashInvitationToken(token), 'hex');
  return expectedHash.length === actualHash.length && timingSafeEqual(expectedHash, actualHash);
}

export function invitationIdFromToken(token: string): string | null {
  return TOKEN_PATTERN.exec(token)?.[1] ?? null;
}
