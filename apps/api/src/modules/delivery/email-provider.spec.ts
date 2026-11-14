import { EmailProvider, escapeEmailHtml, invitationEmail, publicInvitationUrl } from './email-provider';

describe('safe invitation email composing and provider defaults', () => {
  const original = {
    mode: process.env.EMAIL_DELIVERY_MODE,
    publicUrl: process.env.PUBLIC_WEB_URL,
    nodeEnv: process.env.NODE_ENV,
  };
  afterEach(() => {
    if (original.mode === undefined) delete process.env.EMAIL_DELIVERY_MODE;
    else process.env.EMAIL_DELIVERY_MODE = original.mode;
    if (original.publicUrl === undefined) delete process.env.PUBLIC_WEB_URL;
    else process.env.PUBLIC_WEB_URL = original.publicUrl;
    if (original.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = original.nodeEnv;
  });

  it('escapes guest-supplied HTML and preserves the invitation URL', () => {
    const link = 'https://inviteflow.example/invite/example';
    const rendered = invitationEmail('<script>alert(1)</script>', 'A&B <Family>', link);
    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).toContain('&lt;script&gt;');
    expect(rendered.html).toContain('A&amp;B &lt;Family&gt;');
    expect(rendered.html).toContain(link);
    expect(rendered.text).toContain(link);
    expect(escapeEmailHtml(`"'&<>`)).toBe('&quot;&#39;&amp;&lt;&gt;');
  });

  it('builds a HTTPS guest URL and refuses unsafe public URLs', () => {
    process.env.PUBLIC_WEB_URL = 'https://inviteflow.example';
    expect(publicInvitationUrl('abc')).toBe('https://inviteflow.example/invite/abc');
    process.env.PUBLIC_WEB_URL = 'http://inviteflow.example';
    expect(() => publicInvitationUrl('abc')).toThrow(/HTTPS/);
    process.env.PUBLIC_WEB_URL = 'http://localhost:3000';
    expect(publicInvitationUrl('abc')).toBe('http://localhost:3000/invite/abc');
    process.env.EMAIL_DELIVERY_MODE = 'resend';
    expect(() => publicInvitationUrl('abc')).toThrow(/public HTTPS/);
    process.env.PUBLIC_WEB_URL = 'https://inviteflow.example';
    expect(publicInvitationUrl('abc')).toBe('https://inviteflow.example/invite/abc');
    process.env.EMAIL_DELIVERY_MODE = 'gmail';
    process.env.NODE_ENV = 'development';
    process.env.PUBLIC_WEB_URL = 'http://localhost:3000';
    expect(publicInvitationUrl('abc')).toBe('http://localhost:3000/invite/abc');
    process.env.PUBLIC_WEB_URL = 'http://127.0.0.1:3000';
    expect(publicInvitationUrl('abc')).toBe('http://127.0.0.1:3000/invite/abc');
    for (const unsafe of ['http://example.com', 'http://192.168.1.10:3000']) {
      process.env.PUBLIC_WEB_URL = unsafe;
      expect(() => publicInvitationUrl('abc')).toThrow(/public HTTPS/);
    }
    process.env.NODE_ENV = 'test';
    process.env.PUBLIC_WEB_URL = 'http://localhost:3000';
    expect(() => publicInvitationUrl('abc')).toThrow(/public HTTPS/);
    process.env.NODE_ENV = 'development';
    process.env.EMAIL_DELIVERY_MODE = 'resend';
    expect(() => publicInvitationUrl('abc')).toThrow(/public HTTPS/);
  });

  it('rejects unconfigured Gmail SMTP without making network calls', async () => {
    const initial = {
      mode: process.env.EMAIL_DELIVERY_MODE,
      username: process.env.GMAIL_SMTP_USER,
      password: process.env.GMAIL_SMTP_APP_PASSWORD,
    };
    process.env.EMAIL_DELIVERY_MODE = 'gmail';
    delete process.env.GMAIL_SMTP_USER;
    delete process.env.GMAIL_SMTP_APP_PASSWORD;
    try {
      await expect(new EmailProvider().send({
        idempotencyKey: 'test-123', to: 'guest@example.test',
        subject: 'Test', text: 'Test', html: '<p>Test</p>',
      })).rejects.toThrow('GMAIL_SMTP_NOT_CONFIGURED');
    } finally {
      for (const [key, val] of [
        ['EMAIL_DELIVERY_MODE', initial.mode],
        ['GMAIL_SMTP_USER', initial.username],
        ['GMAIL_SMTP_APP_PASSWORD', initial.password],
      ] as const) {
        if (val === undefined) delete process.env[key];
        else process.env[key] = val;
      }
    }
  });

  it('defaults to preview mode and never fetches a provider URL', async () => {
    delete process.env.EMAIL_DELIVERY_MODE;
    const existingFetch = global.fetch;
    const send = jest.fn();
    global.fetch = send as unknown as typeof fetch;
    try {
      const result = await new EmailProvider().send({
        idempotencyKey: 'test-123', to: 'guest@example.test',
        subject: 'Hello', text: 'Hello', html: '<p>Hello</p>',
      });
      expect(result).toEqual({ outcome: 'PREVIEWED', providerId: null });
      expect(send).not.toHaveBeenCalled();
    } finally { global.fetch = existingFetch; }
  });
});
