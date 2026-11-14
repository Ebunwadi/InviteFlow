import {
  createNotificationCredential, notificationActionToken,
  parseNotificationToken, notificationTokenHash,
} from './notification-token';
import { notificationActionUrl, notificationEmail } from './notification-email.message';

describe('guest notification email security', () => {
  const previous = {
    action: process.env.ACCOUNT_ACTION_SECRET,
    mode: process.env.EMAIL_DELIVERY_MODE,
    url: process.env.PUBLIC_WEB_URL,
  };
  beforeAll(() => {
    process.env.ACCOUNT_ACTION_SECRET = 'guest-notification-token-spec-action-secret-1234567';
    process.env.EMAIL_DELIVERY_MODE = 'preview';
    process.env.PUBLIC_WEB_URL = 'http://localhost:3000';
  });
  afterAll(() => {
    for (const [key, value] of [
      ['ACCOUNT_ACTION_SECRET', previous.action],
      ['EMAIL_DELIVERY_MODE', previous.mode],
      ['PUBLIC_WEB_URL', previous.url],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  it('authenticates confirmation and unsubscribe independently and hashes tokens', () => {
    const c = createNotificationCredential();
    const confirm = notificationActionToken('CONFIRM', c.id, c.nonce);
    const unsub = notificationActionToken('UNSUBSCRIBE', c.id, c.nonce);
    expect(c.verificationTokenHash).toBe(notificationTokenHash(confirm));
    expect(c.unsubscribeTokenHash).toBe(notificationTokenHash(unsub));
    expect(c.verificationTokenHash).not.toBe(c.unsubscribeTokenHash);
    expect(parseNotificationToken(confirm, 'CONFIRM')).toEqual({
      id: c.id, tokenHash: c.verificationTokenHash,
    });
    expect(parseNotificationToken(confirm, 'UNSUBSCRIBE')).toBeNull();
    expect(parseNotificationToken(unsub, 'CONFIRM')).toBeNull();
    expect(parseNotificationToken(confirm.slice(0, -1) + '!','CONFIRM')).toBeNull();
    expect(parseNotificationToken('x'.repeat(500), 'CONFIRM')).toBeNull();
    const fresh = createNotificationCredential(c.id);
    expect(parseNotificationToken(notificationActionToken('CONFIRM', fresh.id, fresh.nonce),
      'CONFIRM')?.tokenHash).not.toBe(c.verificationTokenHash);
  });

  it('uses URL fragments for email action links without leaking tokens in paths', () => {
    const credential = createNotificationCredential();
    const token = notificationActionToken('CONFIRM', credential.id, credential.nonce);
    const url = new URL(notificationActionUrl('CONFIRM', token));
    expect(url.origin).toBe('http://localhost:3000');
    expect(url.pathname).toBe('/notifications/confirm');
    expect(url.search).toBe('');
    expect(url.hash).toContain('token=');
    expect(url.pathname + url.search).not.toContain(token);
  });

  it('escapes guest and event names and adds self-service unsubscribe and RSVP links', () => {
    const confirm = notificationEmail('CONFIRM', '<Our Wedding>', '<script>alert(1)</script>', {
      confirm: 'https://example.test/notifications/confirm#token=abc',
      unsubscribe: 'https://example.test/notifications/unsubscribe#token=def',
    });
    expect(confirm.html).toContain('&lt;Our Wedding&gt;');
    expect(confirm.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(confirm.html).not.toContain('<script>alert(1)</script>');
    expect(confirm.text).toContain('Confirm my preferences');
    expect(confirm.text).toContain('Stop or cancel emails');
    const welcome = notificationEmail('WELCOME', 'Celebration', 'Ada', {
      rsvp: 'https://example.test/invite/private',
      unsubscribe: 'https://example.test/notifications/unsubscribe#token=def',
    });
    expect(welcome.text).toContain('Thank you for accepting');
    expect(welcome.text).toContain('View or change my RSVP');
    expect(welcome.text).toContain('/invite/private');
    expect(welcome.text).toContain('/notifications/unsubscribe');
  });
});
