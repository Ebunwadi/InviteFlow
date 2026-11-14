import { randomUUID } from 'node:crypto';
import { actionToken, actionTokenHash, newActionNonce, parseActionToken } from './account-token';
import { accountActionEmail, accountActionUrl } from './account-email.message';

describe('account action links', () => {
  const oldSecret = process.env.ACCOUNT_ACTION_SECRET;
  const oldMode = process.env.EMAIL_DELIVERY_MODE;
  const oldOrigin = process.env.PUBLIC_WEB_URL;
  const oldNodeEnv = process.env.NODE_ENV;
  beforeEach(() => {
    process.env.ACCOUNT_ACTION_SECRET = 'test-only-account-action-signing-secret-1234567890';
    process.env.EMAIL_DELIVERY_MODE = 'preview';
    process.env.PUBLIC_WEB_URL = 'https://inviteflow.example';
  });
  afterEach(() => {
    for (const [name, value] of [
      ['ACCOUNT_ACTION_SECRET', oldSecret],
      ['EMAIL_DELIVERY_MODE', oldMode],
      ['PUBLIC_WEB_URL', oldOrigin],
      ['NODE_ENV', oldNodeEnv],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it('validates purpose-bound, tamper-evident links without storing plaintext', () => {
    const id = randomUUID();
    const nonce = newActionNonce();
    const token = actionToken('RESET_PASSWORD', id, nonce);
    expect(token).not.toEqual(actionTokenHash(token));
    expect(parseActionToken(token, 'RESET_PASSWORD')).toEqual({
      id, tokenHash: actionTokenHash(token),
    });
    expect(parseActionToken(token, 'VERIFY_EMAIL')).toBeNull();
    expect(parseActionToken(token.slice(0, -1) + (token.endsWith('a') ? 'b' : 'a'),
      'RESET_PASSWORD')).toBeNull();
    expect(parseActionToken('garbage', 'RESET_PASSWORD')).toBeNull();
  });

  it('creates actionable account links for same-laptop Gmail SMTP tests', () => {
    process.env.NODE_ENV = 'development';
    process.env.EMAIL_DELIVERY_MODE = 'gmail';
    process.env.PUBLIC_WEB_URL = 'http://localhost:3000';
    const token = actionToken('RESET_PASSWORD', randomUUID(), newActionNonce());
    const url = accountActionUrl('RESET_PASSWORD', token);
    expect(url).toContain('http://localhost:3000/reset-password#token=');
    expect(new URL(url).search).toBe('');
    expect(new URL(url).hash).toContain('token=');
  });

  it('creates fragment-only recovery URLs and escapes user content', () => {
    const token = actionToken('VERIFY_EMAIL', randomUUID(), newActionNonce());
    const url = accountActionUrl('VERIFY_EMAIL', token);
    expect(url).toContain('/verify-email#token=');
    expect(new URL(url).search).toBe('');
    const message = accountActionEmail('VERIFY_EMAIL', '<img src=x>', url);
    expect(message.html).not.toContain('<img');
    expect(message.html).toContain('&lt;img');
    expect(message.text).toContain(url);
  });
});
