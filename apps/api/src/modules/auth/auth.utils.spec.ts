import { createSessionToken, hashSessionToken, normaliseEmail, sessionCookieOptions } from './auth.utils';

describe('Auth utilities', () => {
  it('normalises email for unique account lookup', () => {
    expect(normaliseEmail('  User@Example.COM  ')).toBe('user@example.com');
  });

  it('generates unpredictable session credentials and hashes them before storage', () => {
    const tokenA = createSessionToken();
    const tokenB = createSessionToken();
    expect(tokenA).not.toBe(tokenB);
    expect(tokenA.length).toBeGreaterThan(40);
    expect(hashSessionToken(tokenA)).toHaveLength(64);
    expect(hashSessionToken(tokenA)).not.toContain(tokenA);
  });

  it('sets httponly and same-site cookies', () => {
    expect(sessionCookieOptions()).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' });
  });
});
