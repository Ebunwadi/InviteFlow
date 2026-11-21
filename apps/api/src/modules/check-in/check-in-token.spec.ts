import {
  hashCheckInSecret, idFromQr, makeCheckInPass, normaliseCheckInCode,
  verifyQrSecret,
} from './check-in-token';

describe('signed short QR credentials and unique fallback codes', () => {
  const old = process.env.INVITATION_LINK_SECRET;
  beforeAll(() => {
    process.env.INVITATION_LINK_SECRET = 'sprint-13-check-in-key-never-production-1234567890';
  });
  afterAll(() => {
    if (old === undefined) delete process.env.INVITATION_LINK_SECRET;
    else process.env.INVITATION_LINK_SECRET = old;
  });

  it('fits in a version 3-L QR while hiding all guest names and event IDs', () => {
    const pass = makeCheckInPass();
    expect(pass.qr).toHaveLength(48);
    expect(pass.qr).toMatch(/^C1\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}$/);
    expect(pass.code).toMatch(/^G[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$/);
    expect(pass.nonce).toHaveLength(22);
    expect(idFromQr(pass.qr)).toBe(pass.id);
    expect(verifyQrSecret(pass.qr, pass.id, pass.nonce, pass.qrHash)).toBe(true);
    expect(pass.qrHash).toBe(hashCheckInSecret(pass.qr));
    expect(pass.codeHash).toBe(hashCheckInSecret(pass.code));
    expect(normaliseCheckInCode(pass.code.toLowerCase().slice(0, 5) +
      '-' + pass.code.toLowerCase().slice(5))).toBe(pass.code);
  });

  it('rejects a forged or incorrectly rotated QR without accepting a fallback typo', () => {
    const pass = makeCheckInPass();
    const changed = pass.qr.slice(0, -1) +
      (pass.qr.slice(-1) === 'A' ? 'B' : 'A');
    expect(verifyQrSecret(changed, pass.id, pass.nonce, pass.qrHash)).toBe(false);
    expect(verifyQrSecret(pass.qr, pass.id, makeCheckInPass().nonce,
      pass.qrHash)).toBe(false);
    expect(idFromQr('C1.invalid')).toBeNull();
    expect(normaliseCheckInCode('G00invalid-XX')).toBeNull();
    expect(normaliseCheckInCode('a'.repeat(100))).toBeNull();
    const rotated = makeCheckInPass(pass.id);
    expect(rotated.qr).not.toBe(pass.qr);
    expect(rotated.code).not.toBe(pass.code);
  });
});
