import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const SHAPE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})$/;

/** Event team invites are distinct from account actions and guest consent. */
function signingKey() {
  const key = process.env.ACCOUNT_ACTION_SECRET;
  if (!key || Buffer.byteLength(key, 'utf8') < 32) {
    throw new Error('ACCOUNT_ACTION_SECRET must contain at least 32 secret bytes');
  }
  return key;
}

export function newTeamNonce() {
  return randomBytes(32).toString('base64url');
}

export function teamInvitationToken(id: string, nonce: string) {
  const signature = createHmac('sha256', signingKey())
    .update('inviteflow:team-invite:v1:' + id + ':' + nonce)
    .digest('base64url');
  return id + '.' + nonce + '.' + signature;
}

export function teamInviteHash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Purpose-bound MAC checked before database access. Only a valid token for
 * the signed-in account can activate membership; passive GETs do nothing.
 */
export function parseTeamInviteToken(token: unknown):
  { id: string; tokenHash: string } | null {
  if (typeof token !== 'string' || token.length > 256) return null;
  const match = SHAPE.exec(token);
  if (!match) return null;
  const expected = teamInvitationToken(match[1], match[2]).split('.')[2];
  if (!timingSafeEqual(Buffer.from(match[3]), Buffer.from(expected))) return null;
  return { id: match[1], tokenHash: teamInviteHash(token) };
}
