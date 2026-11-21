import {
  createHash, createHmac, randomBytes, randomUUID, timingSafeEqual,
} from 'node:crypto';

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const QR_PATTERN = /^C1\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{22})$/;
const CODE_PATTERN = /^G[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$/;

/**
 * Domain-separated from guest links using the existing 32+-byte server key.
 * The QR encodes only a pass ID and a MAC, not guest or event details.
 * Small enough for a self-contained QR Version 3-L symbol (48 bytes).
 */
function signingKey(): string {
  const secret = process.env.INVITATION_LINK_SECRET;
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('INVITATION_LINK_SECRET must have >=32 secret bytes');
  }
  return secret;
}

function mac(domain: string, id: string, nonce: string): Buffer {
  return createHmac('sha256', signingKey())
    .update('inviteflow:check-in:v1:' + domain + ':' + id + ':' + nonce)
    .digest();
}

export function hashCheckInSecret(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function makeCheckInPass(
  id: string = randomUUID(), nonce: string = randomBytes(16).toString('base64url'),
) {
  const idEncoded = Buffer.from(id.replace(/-/g, ''), 'hex').toString('base64url');
  const qr = 'C1.' + idEncoded + '.' + mac('qr', id, nonce).subarray(0, 16).toString('base64url');
  const digest = mac('fallback', id, nonce);
  let bits = 0, accumulator = 0, chars = '';
  for (const byte of digest) {
    accumulator = (accumulator << 8) | byte;
    bits += 8;
    while (bits >= 5 && chars.length < 12) {
      bits -= 5;
      chars += CODE_ALPHABET[(accumulator >>> bits) & 31];
    }
    if (chars.length >= 12) break;
  }
  const code = 'G' + chars;
  return {
    id, nonce, qr, code, qrHash: hashCheckInSecret(qr),
    codeHash: hashCheckInSecret(code),
  };
}

export function verifyQrSecret(credential: string, id: string, nonce: string, storedHash: string) {
  const match = QR_PATTERN.exec(credential);
  if (!match) return false;
  const raw = Buffer.from(match[1], 'base64url');
  if (raw.length !== 16) return false;
  const encodedId = [
    raw.toString('hex').slice(0, 8), raw.toString('hex').slice(8, 12),
    raw.toString('hex').slice(12, 16), raw.toString('hex').slice(16, 20),
    raw.toString('hex').slice(20),
  ].join('-');
  if (encodedId !== id) return false;
  const expected = makeCheckInPass(id, nonce);
  const a = Buffer.from(expected.qr), b = Buffer.from(credential);
  const x = Buffer.from(expected.qrHash, 'hex'), y = Buffer.from(storedHash, 'hex');
  return a.length === b.length && x.length === y.length &&
    timingSafeEqual(a, b) && timingSafeEqual(x, y);
}

export function idFromQr(credential: string): string | null {
  const match = QR_PATTERN.exec(credential);
  if (!match) return null;
  const raw = Buffer.from(match[1], 'base64url');
  if (raw.length !== 16) return null;
  const hex = raw.toString('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16),
    hex.slice(16, 20), hex.slice(20)].join('-');
}

export function normaliseCheckInCode(value: string): string | null {
  if (typeof value !== 'string' || value.length > 80) return null;
  const code = value.toUpperCase().replace(/[\s-]+/g, '');
  return CODE_PATTERN.test(code) ? code : null;
}
